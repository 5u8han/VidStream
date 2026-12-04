"""A start-only browser endpoint for a single guided VidStream installation."""

import hashlib
import hmac
import html
import ipaddress
import json
import os
import re
import secrets
import stat
import threading
import time
import uuid
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PREFIX = "/vidstream-host/"
SESSION = "vidstream_power"
PAIR = "vidstream_power_pair"
MONTH = 30 * 86400


def digest(secret, value):
    return hmac.new(secret, value.encode("ascii"), hashlib.sha256).hexdigest()


def common_bind(first, second):
    if first == second or second == "0.0.0.0":
        return first
    if first == "0.0.0.0":
        return second
    return "127.0.0.1"


class LimitedServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, portal):
        self.portal = portal
        self.slots = threading.BoundedSemaphore(12)
        super().__init__(address, PowerRequest)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


class PowerPage:
    def __init__(self, helper):
        self.helper = helper
        self.record = helper.install / ".vidstream-power.json"
        self.server = None
        self.lock = threading.Lock()
        self.token = None
        self.pending = None
        self.busy = False
        self.last = None
        self.next_check = 0
        self.source_stamp = None
        self.status_lock = threading.Lock()
        self.status_until = 0
        self.gallery_state = "Checking"

    def gallery_status(self):
        if time.monotonic() < self.status_until or not self.status_lock.acquire(blocking=False):
            return self.gallery_state
        try:
            ids = self.helper.run(self.helper.compose_args + ["ps", "-q", "--status", "running", "stream"], timeout=5)
            self.gallery_state = "Running" if ids else "Stopped"
        except Exception:
            self.gallery_state = "Docker status unavailable"
        finally:
            self.status_until = time.monotonic() + 5
            self.status_lock.release()
        return self.gallery_state

    def stored(self):
        info = self.record.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > 4096:
            raise ValueError("Invalid browser power settings on this host.")
        data = json.loads(self.record.read_text(encoding="utf-8"))
        if not re.fullmatch(r"[0-9a-f]{64}", data["key"]) or not 1024 <= data["port"] <= 65535:
            raise ValueError("Invalid browser power settings on this host.")
        ipaddress.IPv4Address(data["bind"])
        return data

    def save(self, data):
        from host_management import private_file
        draft = private_file(self.helper.install, json.dumps(data).encode())
        try:
            os.replace(draft, self.record)
        finally:
            draft.unlink(missing_ok=True)

    def applied_bind(self):
        ids = self.helper.run(self.helper.compose_args + ["ps", "-q", "--status", "running", "stream"]).splitlines()
        if len(ids) != 1:
            return None
        ports = json.loads(self.helper.run([self.helper.docker, "inspect", "--format",
                                            "{{json .NetworkSettings.Ports}}", ids[0]]))
        mappings = (ports or {}).get("4000/tcp") or []
        hosts = [binding.get("HostIp") for binding in mappings]
        binds = [host for host in hosts if isinstance(host, str) and re.fullmatch(r"[0-9.]+", host)]
        # A reverse-proxy-only installation gets a loopback endpoint.
        return binds[0] if len(binds) == 1 else "127.0.0.1"

    def close(self):
        server, self.server = self.server, None
        if server:
            server.shutdown()
            server.server_close()

    def configure(self, settings, pairing):
        try:
            data = self.stored()
        except FileNotFoundError:
            if not pairing:
                self.close()
                return
            data = {"key": secrets.token_hex(32), "bind": "127.0.0.1", "port": 47831}
        active_bind = self.applied_bind()
        desired = settings["bind"]
        if active_bind is not None:
            desired = common_bind(active_bind, desired)
        if pairing:
            if active_bind is None:
                raise RuntimeError("The running gallery could not authorize the browser power page.")
            desired_port = int(os.environ.get("VIDSTREAM_POWER_PORT", data["port"]))
            if not 1024 <= desired_port <= 65535:
                raise ValueError("Choose a browser power port between 1024 and 65535.")
            data.update(port=desired_port, bind=desired)
            self.save(data)
        bind = common_bind(desired, data["bind"])
        address = (bind, data["port"])
        if self.server and self.server.server_address != address:
            self.close()
        self.secret = bytes.fromhex(data["key"])
        self.gallery_url = settings["url"]
        if self.server is None:
            try:
                self.server = LimitedServer(address, self)
            except OSError as error:
                raise RuntimeError("The saved browser power port is unavailable. Set VIDSTREAM_POWER_PORT on this host, then reconnect the helper.") from error
            threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.source_stamp = self.stamp()

    def stamp(self):
        return (self.helper.compose.stat().st_mtime_ns, self.record.stat().st_mtime_ns)

    def maintain(self):
        if time.monotonic() < self.next_check:
            return
        self.next_check = time.monotonic() + 2
        try:
            if self.server is not None and self.stamp() == self.source_stamp:
                return
            if not self.record.exists():
                self.close()
                return
            self.configure(self.helper.inspect()["deployment"], False)
        except Exception as error:
            self.close()
            self.next_check = time.monotonic() + 30
            print("Browser power page unavailable:", str(error)[:256], flush=True)

    def issue(self, settings, job_id):
        self.configure(settings, True)
        ticket = secrets.token_urlsafe(32)
        with self.lock:
            self.token = (ticket, time.monotonic() + 180)
        return {"port": self.server.server_port, "claim": job_id, "ticket": ticket}

    def redeem(self, raw):
        with self.lock:
            if self.token and self.token[1] >= time.monotonic() and hmac.compare_digest(self.token[0], raw):
                self.token = None
                return True
        return False

    def recovery_code(self):
        return digest(self.secret, "owner recovery")[:32]

    def session(self):
        expires = str(int(time.time()) + MONTH)
        payload = expires + "." + secrets.token_hex(12)
        return payload + "." + digest(self.secret, "browser " + payload)

    def authorized(self, raw):
        if not re.fullmatch(r"[0-9]{10,12}\.[a-f0-9]{24}\.[a-f0-9]{64}", raw):
            return False
        payload, signature = raw.rsplit(".", 1)
        return int(payload.split(".")[0]) > time.time() and hmac.compare_digest(digest(self.secret, "browser " + payload), signature)

    def queue_start(self):
        with self.lock:
            if self.busy or self.pending is not None:
                return False
            self.pending = {"id": str(uuid.uuid4()), "action": "start"}
            self.last = dict(self.pending, state="queued")
            return True

    def take(self):
        with self.lock:
            pending, self.pending = self.pending, None
            if pending:
                self.busy = True
            return pending

    def action(self, job, state, message=""):
        with self.lock:
            self.busy = state == "running"
            if job["action"] in ("stop", "migrate", "apply", "start"):
                self.pending = None
                self.last = {"id": job["id"], "action": job["action"], "state": state, "message": message}
                self.status_until = 0


class PowerRequest(BaseHTTPRequestHandler):
    server_version = "VidStream"
    sys_version = ""

    def setup(self):
        self.request.settimeout(6)
        super().setup()

    def log_message(self, *args):
        pass

    def reply(self, status, data, content_type="text/plain; charset=utf-8", cookies=(), location=None):
        body = data.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
        if self.path == PREFIX + "check":
            try:
                origin = urlsplit(self.headers.get("Origin", ""))
                here = urlsplit("//" + self.headers.get("Host", ""))
                if origin.scheme in ("http", "https") and origin.hostname and origin.hostname == here.hostname and not origin.username:
                    self.send_header("Access-Control-Allow-Origin", origin.geturl())
            except ValueError:
                pass
            self.send_header("Vary", "Origin")
        if location:
            self.send_header("Location", location)
        for cookie in cookies:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def cookie(self, name):
        try:
            value = SimpleCookie(self.headers.get("Cookie", "")).get(name)
            if value and value.value.isascii():
                return value.value
        except ValueError:
            pass
        return ""

    def set_cookie(self, name, value, age):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" or self.headers.get("Origin", "").startswith("https://") else ""
        return f"{name}={value}; Path={PREFIX}; Max-Age={age}; SameSite=Strict; HttpOnly{secure}"

    def confirmed_origin(self):
        try:
            origin = urlsplit(self.headers.get("Origin", ""))
            return (origin.scheme in ("http", "https") and origin.netloc == self.headers.get("Host")
                    and not origin.path and not origin.query and not origin.fragment and not origin.username
                    and self.headers.get("Sec-Fetch-Site") != "cross-site")
        except ValueError:
            return False

    def login(self, job_id=""):
        portal = self.server.portal
        destination = PREFIX + ("?job=" + job_id if job_id else "")
        self.reply(303, "", cookies=(self.set_cookie(SESSION, portal.session(), MONTH), self.set_cookie(PAIR, "", 0)), location=destination)

    def waiting_job(self):
        value = parse_qs(urlsplit(self.path).query).get("job", [""])[0]
        return value if re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", value) else ""

    def do_GET(self):
        route = urlsplit(self.path)
        if route.path == PREFIX + "check" and not route.query:
            return self.reply(200, '{"service":"vidstream-power","version":1}', "application/json")
        if route.path != PREFIX:
            return self.reply(404, "Page unavailable.")
        portal = self.server.portal
        if portal.redeem(self.cookie(PAIR)):
            return self.login(self.waiting_job())
        if portal.authorized(self.cookie(SESSION)):
            return self.page()
        self.page(locked=True)

    def do_POST(self):
        if not self.confirmed_origin():
            return self.reply(403, "Open the power page on this host to continue.")
        if self.headers.get_content_type() != "application/x-www-form-urlencoded":
            return self.reply(415, "Use a power page form.")
        try:
            size = int(self.headers.get("Content-Length", "-1"))
            if not 0 <= size <= 256:
                raise ValueError()
            data = parse_qs(self.rfile.read(size).decode("ascii"), max_num_fields=2)
        except (ValueError, UnicodeError):
            return self.reply(400, "Invalid form.")
        portal = self.server.portal
        if self.path == PREFIX + "unlock":
            code = data.get("code", [""])[0]
            if not re.fullmatch("[0-9a-f]{32}", code) or not hmac.compare_digest(code, portal.recovery_code()):
                return self.page(locked=True, note="That recovery code did not match.")
            return self.login()
        if not portal.authorized(self.cookie(SESSION)):
            return self.reply(403, "Unlock the power page first.")
        if self.path == PREFIX + "start":
            if not portal.queue_start():
                return self.page(note="Another host action is in progress.")
            return self.reply(303, "", location=PREFIX)
        if self.path == PREFIX + "recovery":
            return self.page(note="Store this power recovery code privately: " + portal.recovery_code())
        if self.path == PREFIX + "logout":
            return self.reply(303, "", cookies=(self.set_cookie(SESSION, "", 0),), location=PREFIX)
        self.reply(404, "Page unavailable.")

    def page(self, locked=False, note=""):
        portal = self.server.portal
        refresh = ""
        if locked:
            controls = ('<form method="post" action="unlock"><label>Power recovery code '
                        '<input name="code" type="password" autocomplete="current-password" required maxlength="32"></label>'
                        '<button>Unlock</button></form><p>Pair this browser from the signed-in gallery, or enter the recovery code saved from this page.</p>')
        else:
            with portal.lock:
                job = dict(portal.last or {})
                busy = portal.busy or portal.pending is not None
            action = {"migrate": "Prepare to move", "start": "Start gallery", "apply": "Restart gallery", "stop": "Stop gallery"}.get(job.get("action"), "")
            state = {"queued": "queued", "running": "working", "done": "complete", "failed": "failed"}.get(job.get("state"), "")
            waiting = self.waiting_job()
            waiting_for_host = bool(waiting and waiting != job.get("id"))
            status = f"{action} · {state} · {job['id']}" if action else "Power controls are ready."
            if waiting_for_host:
                status = f"Waiting for host confirmation of {waiting}. Check the host action log for this ID if the helper was restarted."
            gallery_state = portal.gallery_status()
            if job.get("action") == "migrate" and state == "complete" and not waiting_for_host:
                status += (" · Ready to copy compose.yaml and vidstream-local." if gallery_state == "Stopped"
                           else " · Confirm the gallery is stopped before copying.")
            elif state == "failed" and not waiting_for_host:
                status += " · " + job.get("message", "")
            if busy or waiting_for_host:
                refresh = '<meta http-equiv="refresh" content="4">'
            disabled = " disabled" if busy or waiting_for_host else ""
            indicator = ""
            if waiting_for_host or state in ("working", "queued", "complete"):
                complete = state == "complete" and not waiting_for_host
                label = "Waiting for host confirmation" if waiting_for_host else f"{action} · {state}"
                value = ' aria-valuenow="100"' if complete else ""
                indicator = (f'<div class="meter" role="progressbar" aria-label="{html.escape(label)}"{value}>'
                             f'{html.escape(label)}{" · 100%" if complete else ""}</div>')
            controls = (f'<p>Gallery: {gallery_state}</p>{indicator}<p role="status">{html.escape(status)}</p><form method="post" action="start"><button{disabled}>Start gallery</button></form>'
                        '<p>If copying a library to another host, finish the copy before starting either instance.</p>'
                        '<p><a href="./">Refresh status</a></p>'
                        '<form method="post" action="recovery"><button>Show recovery code</button></form>'
                        '<form method="post" action="logout"><button>Lock this browser</button></form>')
            gallery = portal.gallery_url
            if self.headers.get("X-Forwarded-Proto") == "https":
                gallery = "/"
            controls += f'<p><a href="{html.escape(gallery, quote=True)}">Open gallery</a></p>'
        html_page = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
                     '<title>VidStream power</title>' + refresh + '<style>:root{color-scheme:light dark;font:1rem/1.5 system-ui}'
                     'main{max-width:34rem;margin:8vh auto;padding:1rem}button,input{font:inherit;padding:.4rem .7rem;margin:.25rem .2rem .25rem 0}'
                     '.meter{position:relative;isolation:isolate;overflow:hidden;border:1px solid;border-radius:.4rem;padding:.2rem .55rem;font-size:.85rem}'
                     '.meter:before{content:"";position:absolute;inset:0;z-index:-1;background:#4a88ce55}.meter:not([aria-valuenow]):before{width:42%;animation:sweep 2s ease-in-out alternate infinite}'
                     '@keyframes sweep{from{transform:translateX(-60%)}to{transform:translateX(195%)}}@media(prefers-reduced-motion:reduce){.meter:not([aria-valuenow]):before{animation:none}}'
                     'p{overflow-wrap:anywhere}form{display:inline-block}</style></head><body><main><h1>VidStream power</h1>'
                     + ('<p>' + html.escape(note) + '</p>' if note else '') + controls + '</main></body></html>')
        self.reply(200, html_page, "text/html; charset=utf-8")
