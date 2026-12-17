"""Host-side operations for the guided installation. Only approved media trees are browsable."""

import argparse
from contextlib import contextmanager
import csv
import datetime
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import uuid

from power_page import PowerPage
from favorite_tags import write_favorite
from host_folders import dialog_kind, media_roots, native_selection


def within(child, parent):
    return child == parent or parent in child.parents


def safe_root(folder, install, source, browse_volume=False):
    home = Path.home().resolve()
    system = [Path(os.environ[k]).resolve() for k in ("WINDIR", "ProgramData", "ProgramFiles", "ProgramFiles(x86)") if os.environ.get(k)] if os.name == "nt" else [
        Path(p) for p in ("/dev", "/etc", "/run", "/proc", "/sys", "/root", "/private", "/var/run", "/usr", "/bin", "/sbin", "/boot", "/System", "/Library", "/Applications")]
    if os.name != "nt" and within(folder, Path("/run/media") / home.name) and folder != Path("/run/media") / home.name:
        system.remove(Path("/run"))
    return (folder.is_absolute() and (folder != Path(folder.anchor) or browse_volume) and not within(home, folder)
            and not any(part.startswith(".") for part in folder.parts[1:])
            and not any(within(folder, p) or within(p, folder) for p in system)
            and not any(within(p, folder) or (within(folder, p) and p != home and not within(folder, p / "media"))
                        for p in [source, install])
            and not within(folder, install / "vidstream-local"))


@contextmanager
def edit_lock(install):
    lock = install / ".vidstream-edit.lock"
    try:
        if os.name == "nt":
            handle = lock.open("xb")
        else:
            lock.mkdir(mode=0o700)
    except FileExistsError:
        raise RuntimeError("Another Start-Here or installation action is in progress. Try again when it finishes.") from None
    try:
        yield
    finally:
        if os.name == "nt":
            handle.close()
            lock.unlink()
        else:
            lock.rmdir()


def read_roots(install):
    file = install / ".vidstream-media-roots.json"
    if not file.exists():
        return []
    if file.is_symlink() or not file.is_file() or file.stat().st_size > 262144:
        raise RuntimeError("The host's folder permissions file is invalid. Check it on the host.")
    roots = json.loads(file.read_text(encoding="utf-8"))
    if not isinstance(roots, list) or not all(isinstance(r, str) and Path(r).is_absolute() for r in roots):
        raise RuntimeError("The host's folder permissions file is invalid.")
    return [Path(r) for r in roots]


def private_file(install, content):
    with tempfile.NamedTemporaryFile(prefix=".compose-host-", dir=install, delete=False) as draft:
        try:
            draft.write(content)
            draft.flush()
            os.fsync(draft.fileno())
        except BaseException:
            draft.close()
            os.unlink(draft.name)
            raise
        return Path(draft.name)


def approve(install, source, folder):
    return approve_selections(install, source, [folder])


def approve_selections(install, source, selections):
    resolved = [folder.resolve(strict=True) for folder in selections]
    if not all(folder.is_dir() and safe_root(folder, install, source) for folder in resolved):
        raise RuntimeError("Choose dedicated media directories outside your installation, home root and system folders.")
    with edit_lock(install):
        roots = sorted(set([*read_roots(install), *resolved]))
        draft = private_file(install, json.dumps(list(map(str, roots))).encode())
        try:
            os.replace(draft, install / ".vidstream-media-roots.json")
        finally:
            draft.unlink(missing_ok=True)
    return resolved


class Management:
    status_file = "host-status.json"
    request_file = "host-request.json"
    lock_file = ".vidstream-host-helper.lock"
    max_request = 256 * 1024
    actions = {"inspect", "browse", "pick-folders", "apply-folders", "save", "apply", "restart", "stop", "migrate", "power", "favorite-tag"}

    def __init__(self, *args):
        super().__init__(*args)
        self.state = {"job": None, "platform": sys.platform, "canRestart": True}
        self.snapshot = None
        self.wake_at = None
        self.power = PowerPage(self)

    def valid_request(self, data):
        if data.get("action") == "restart":
            return set(data) == {"id", "action"}
        if data.get("action") == "favorite-tag":
            return set(data) == {"id", "action", "relative", "size", "modified", "favorite"}
        return (isinstance(data.get("action"), str) and data["action"] in self.actions
                and set(data) <= {"id", "action", "path", "offset", "folders", "revision", "deployment", "resumeMinutes", "mediaWritable"})

    def supports_image(self, image):
        return image == "vidstream-starter:local" or bool(re.fullmatch(r"(?:docker\.io/)?5u8han/vidstream(?::[\w.-]+|@sha256:[0-9a-f]{64})?", image))

    def editor(self, image, option, content):
        mount = io.StringIO()
        csv.writer(mount, lineterminator="").writerow(["type=bind", "source=" + str(self.source / "scripts" / "setup-compose.js"),
                                                       "target=/tmp/vidstream-compose.js", "readonly"])
        command = [self.docker, "run", "--rm", "--pull", "never", "--network", "none", "--read-only",
                   "--security-opt", "no-new-privileges:true", "--cap-drop", "ALL", "-i", "--mount", mount.getvalue(),
                   "--entrypoint", "node", image, "/tmp/vidstream-compose.js", option]
        result = subprocess.run(command, input=content, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=40)
        if result.returncode:
            messages = result.stderr.decode(errors="replace").splitlines()
            error = next((s for s in messages if s.startswith("VidStream setup: ")), None)
            raise RuntimeError(error[:400] if error else "The Compose editor could not run. Check the host helper log and Docker image.")
        return result.stdout

    def document(self):
        if self.compose.is_symlink() or not self.compose.is_file() or self.compose.stat().st_size > 1024 * 1024:
            raise RuntimeError("Select the private compose.yaml generated by Start-Here.")
        return self.compose.read_bytes()

    def inspect(self):
        raw = self.document()
        revision = hashlib.sha256(raw).hexdigest()
        if not self.snapshot or self.snapshot["revision"] != revision:
            self.validate_install()
            image = self.run(self.compose_args + ["config", "--images", "stream"])
            model = json.loads(self.editor(image, "--host-inspect", raw))
            self.snapshot = dict(model, revision=revision, image=image)
        return self.snapshot

    def roots(self, model):
        discovered = set(media_roots())
        roots = [*read_roots(self.install), *(Path(m["path"]) for m in model["folders"]), *sorted(discovered)]
        allowed = []
        for root in roots:
            if root in allowed:
                continue
            try:
                resolved = root.resolve(strict=True)
                volume = os.name == "nt" and root in discovered and root == Path(root.anchor)
                if (root == resolved and resolved.is_dir() and
                        safe_root(resolved, self.install, self.source, browse_volume=volume)):
                    allowed.append(resolved)
            except (OSError, RuntimeError):
                continue
        return allowed

    def directory(self, value, roots):
        if not isinstance(value, str) or not value or len(value) > 4096 or any(ord(c) < 32 for c in value):
            raise ValueError("Choose a directory from the host picker.")
        path = Path(value)
        if not path.is_absolute() or any(p.startswith(".") for p in path.parts[1:]) or not any(within(path, r) for r in roots):
            raise ValueError("This directory is outside the host's approved media folders.")
        resolved = path.resolve(strict=True)
        volume = os.name == "nt" and resolved in roots and resolved == Path(resolved.anchor)
        if (resolved != path or not resolved.is_dir() or not safe_root(resolved, self.install, self.source, browse_volume=volume)
                or not any(within(resolved, r) for r in roots)):
            raise ValueError("Choose an existing folder under a listed media location.")
        return resolved

    def browse(self, data, model):
        path = self.directory(data.get("path"), self.roots(model))
        offset = data.get("offset", 0)
        if type(offset) is not int or not 0 <= offset <= 10000000:
            raise ValueError("Invalid directory page.")
        with os.scandir(path) as entries:
            names = sorted((e.name for e in entries if not e.name.startswith(".") and
                            not e.is_symlink() and e.is_dir(follow_symlinks=False) and
                            safe_root(path / e.name, self.install, self.source) and
                            not any(ord(c) < 32 for c in e.name)),
                           key=lambda name: (name.casefold(), name))
        end = offset + 100
        return {"path": str(path), "selectable": path.parent != path, "folders": [{"path": str(path / n), "name": n} for n in names[offset:end]],
                "nextOffset": end if end < len(names) else None}

    def save(self, data, apply_folders=False):
        folders = data.get("folders")
        deployment = data.get("deployment")
        if "mediaWritable" in data and type(data["mediaWritable"]) is not bool:
            raise ValueError("Choose a valid media access mode.")
        if (not isinstance(folders, list) or not 1 <= len(folders) <= 256 or
                not all(isinstance(f, str) and 0 < len(f) <= 4096 for f in folders) or
                (not apply_folders and (not isinstance(deployment, dict) or
                 not {"port", "bind", "host", "swap", "memory"} <= set(deployment)))):
            raise ValueError("Choose at least one folder and complete the memory and access fields.")
        with edit_lock(self.install):
            self.validate_install()
            model = self.inspect()
            if data.get("revision") != model["revision"]:
                raise ValueError("The saved Compose file changed. Refresh settings before saving again.")
            existing = {f["path"] for f in model["folders"]}
            roots = self.roots(model)
            checked = [f if f in existing else str(self.directory(f, roots)) for f in folders]
            if any(f not in existing and Path(f) == Path(f).parent for f in checked):
                raise ValueError("Choose a media folder inside the drive, rather than the entire drive.")
            if apply_folders:
                self.check_sources([{"path": f} for f in checked])
                deployment = model["deployment"]
            role = self.live_role()
            raw = self.document()
            if hashlib.sha256(raw).hexdigest() != model["revision"]:
                raise ValueError("The Compose file changed. Reload the installation settings.")
            payload = {"compose": raw.decode(), "folders": checked, "role": role, "deployment": deployment,
                       "storageDirectory": str(self.install / "vidstream-local")}
            if "mediaWritable" in data:
                payload["mediaWritable"] = data["mediaWritable"]
            updated = self.editor(model["image"], "--host-edit", json.dumps(payload).encode())
            draft = private_file(self.install, updated)
            try:
                self.run([*self.compose_args[:-1], str(draft), "config", "--quiet"])
                if self.document() != raw:
                    raise ValueError("The saved settings were edited on the host. Reload them before continuing.")
                os.replace(draft, self.compose)
            finally:
                draft.unlink(missing_ok=True)
            if apply_folders:
                try:
                    self.up(restart=True)
                except (RuntimeError, OSError, subprocess.SubprocessError) as error:
                    if self.document() != updated:
                        raise RuntimeError("Docker could not apply the folders and compose.yaml was edited separately. Review the saved settings on the host.") from error
                    restore = private_file(self.install, raw)
                    try:
                        os.replace(restore, self.compose)
                    finally:
                        restore.unlink(missing_ok=True)
                    try:
                        self.check_sources(model["folders"])
                        self.up(restart=False)
                    except (RuntimeError, OSError, subprocess.SubprocessError) as recovery:
                        raise RuntimeError("Docker could not load the folders. The previous compose.yaml was restored. Check Docker and media availability, then start the saved installation.") from recovery
                    raise RuntimeError("Docker could not load the new folders. The previous settings were restored and the gallery is running.") from error
            saved = self.inspect()
            return {"revision": saved["revision"], "url": saved["deployment"]["url"], "folders": saved["folders"],
                    "mediaWritable": saved.get("mediaWritable", False),
                    "roots": [{"path": str(root), "name": root.name} for root in self.roots(saved)]}

    def live_role(self):
        script = ('fetch("http://127.0.0.1:4000/health",{signal:AbortSignal.timeout(3000)})'
                  '.then(r=>r.json()).then(v=>{if(!v.ok)throw Error(); console.log(v.role)})'
                  '.catch(()=>process.exitCode=1)')
        role = self.run(self.compose_args + ["exec", "-T", "stream", "node", "-e", script])
        if role not in ("node", "server"):
            raise RuntimeError("The running node role could not be confirmed.")
        return role

    def apply(self, restart=True):
        with edit_lock(self.install):
            self.validate_install()
            if not restart and self.run(self.compose_args + ["ps", "-q", "--status", "running", "stream"]):
                return False
            self.check_sources(self.inspect()["folders"])
            self.up(restart)
            return True

    def check_sources(self, folders):
        for folder in folders:
            source = Path(folder["path"])
            if source.resolve(strict=True) != source or not source.is_dir():
                raise RuntimeError("A configured source disappeared or now resolves through a link. Restore its mount before applying.")

    def up(self, restart):
        options = ["--force-recreate"] if restart else []
        self.run(self.compose_args + ["up", "-d", "--wait", "--no-deps", "--pull", "never", "--no-build", *options, "stream"], timeout=900)

    def restart_running(self):
        with edit_lock(self.install):
            if self.compose.is_symlink() or not self.compose.is_file():
                raise RuntimeError("Open Start-Here with the existing guided Compose file.")
            containers = self.run([self.docker, "container", "ls", "--quiet", "--no-trunc",
                                   "--filter", "label=com.docker.compose.project=vidstream-starter",
                                   "--filter", "label=com.docker.compose.service=stream",
                                   "--filter", "label=com.docker.compose.oneoff=False"]).splitlines()
            if len(containers) != 1 or not re.fullmatch(r"[0-9a-f]{64}", containers[0]):
                raise RuntimeError("The host could not identify one running VidStream service.")
            container = containers[0]
            saved = self.run([self.docker, "container", "inspect", "--format",
                              '{{index .Config.Labels "com.docker.compose.project.config_files"}}', container])
            if not saved or Path(saved).resolve() != self.compose:
                raise RuntimeError("The running service uses a different Compose file. Open the original Start-Here.")
            self.run([self.docker, "container", "restart", container], timeout=420)
            deadline = time.monotonic() + 150
            while time.monotonic() < deadline:
                state = self.run([self.docker, "container", "inspect", "--format",
                                  "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}", container])
                if state in ("running healthy", "running"):
                    return
                if state.split(" ", 1)[0] in ("exited", "dead"):
                    raise RuntimeError("VidStream stopped again after restarting. Check the container log on the host.")
                time.sleep(1)
            raise RuntimeError("VidStream restarted, but Docker did not report healthy playback service. Check the container log on the host.")

    def lifecycle(self, flag, job_id):
        options = {"stop": ("--stop-only", "-StopOnly"), "migrate": ("--prepare-move", "-PrepareMove")}
        unix, windows = options[flag]
        if os.name == "nt":
            command = ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
                       str(self.source / "Start-Here.ps1"), windows]
        else:
            command = ["bash", str(self.source / "Start-Here.sh"), unix]
        env = {**os.environ, "VIDSTREAM_INSTALL_DIR": str(self.install), "VIDSTREAM_HELPER_CHILD": "1"}
        with open(self.install / ".vidstream-host-actions.log", "ab") as log:
            def record(state):
                stamp = datetime.datetime.now(datetime.timezone.utc).isoformat()
                log.write(f"{stamp} {flag} {job_id} {state}\n".encode())
                log.flush()
            record("STARTED")
            try:
                result = subprocess.run(command, cwd=self.source, env=env, stdin=subprocess.DEVNULL,
                                        stdout=log, stderr=subprocess.STDOUT)
            except OSError:
                record("FAILED TO START")
                raise
            record("FAILED" if result.returncode else ("READY TO COPY" if flag == "migrate" else "STOPPED"))
        if result.returncode:
            raise RuntimeError("The host action could not finish. Inspect .vidstream-host-actions.log on the host.")

    def dispatch(self, data):
        action = data["action"]
        if action == "restart":
            self.restart_running()
            self.wake_at = None
            return {}, "VidStream restarted."
        model = self.inspect()
        if action == "favorite-tag":
            relative = data["relative"]
            size, modified, favorite = data["size"], data["modified"], data["favorite"]
            if (sys.platform != "darwin" or not isinstance(relative, str) or len(relative) > 4096
                    or any(ord(c) < 32 for c in relative) or type(size) is not int or size < 0
                    or type(modified) not in (int, float) or not math.isfinite(modified) or type(favorite) is not bool):
                raise ValueError("The indexed file could not be tagged on this host.")
            collection, _, filename = relative.partition("/")
            folder = next((entry for entry in model["folders"] if entry["name"] == collection and entry.get("writable")), None)
            root = Path(folder["path"]) if folder else None
            if not root or root.resolve(strict=True) != root or not safe_root(root, self.install, self.source):
                raise ValueError("This library is no longer available for writing.")
            return {"kind": write_favorite(root, filename, size, modified, favorite)}, "Favorite tag updated."
        if action == "power":
            return self.power.issue(model["deployment"], data["id"]), "Browser power page is ready."
        if action == "start":
            self.wake_at = None
            self.apply(restart=False)
            return {}, "The gallery is running."
        if action == "inspect":
            result = {k: model[k] for k in ("revision", "role", "storage", "folders", "deployment")}
            result["nativePicker"] = bool(dialog_kind())
            result["mediaWritable"] = model.get("mediaWritable", False)
            result["role"] = self.live_role()
            result["roots"] = [{"path": str(r), "name": r.name} for r in self.roots(model)]
            return result, "Installation settings loaded."
        if action == "pick-folders":
            selections = native_selection()
            if not selections:
                return {"paths": []}, "Folder selection canceled."
            approved = approve_selections(self.install, self.source, selections)
            return {"paths": list(map(str, approved))}, "Host folders selected."
        if action == "apply-folders":
            updated = self.save(data, apply_folders=True)
            return updated, "Docker has loaded your media folders."
        if action == "browse":
            return self.browse(data, model), "Folders loaded."
        if action == "save":
            return self.save(data), "Saved to compose.yaml. Apply when you are ready."
        if action == "apply":
            self.apply()
            self.wake_at = None
            return {"url": model["deployment"]["url"]}, "Saved settings applied."
        self.validate_install()
        if action == "stop":
            delay = data.get("resumeMinutes", 0)
            if type(delay) is not int or not 0 <= delay <= 1440:
                raise ValueError("Choose a restart delay between 0 and 1440 minutes.")
            self.lifecycle("stop", data["id"])
            self.wake_at = time.monotonic() + delay * 60 if delay else None
            return {}, "VidStream stopped." if not delay else "VidStream stopped. The host has scheduled its restart."
        if action == "migrate":
            self.wake_at = None
            self.lifecycle("migrate", data["id"])
            return {}, "Ready to move. Copy compose.yaml and vidstream-local from the stopped host; remap your source media separately."
        raise ValueError("Unknown host action.")

    def perform(self, data):
        job = {"id": data["id"], "action": data["action"]}
        self.power.action(job, "running")
        self.write(job={**job, "state": "running", "message": "Working on the VidStream host."})
        try:
            result, message = self.dispatch(data)
            self.power.action(job, "done")
            self.write(job={**job, "state": "done", "message": message, "result": result})
        except Exception as error:
            print("Host action failed:", repr(error), flush=True)
            message = str(error)[:400] if isinstance(error, (ValueError, RuntimeError)) else "The host could not finish. Check folder access and the host helper log."
            self.power.action(job, "failed", message)
            self.write(job={**job, "state": "failed", "message": message})

    def tick(self):
        self.power.maintain()
        pending = self.power.take()
        if pending:
            self.perform(pending)
        if self.wake_at is not None and time.monotonic() >= self.wake_at:
            self.wake_at = None
            self.perform({"action": "start", "id": str(uuid.uuid4())})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--approve", required=True, type=Path)
    parser.add_argument("--install", required=True, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        approve(args.install.resolve(strict=True), Path(__file__).resolve().parents[1], args.approve)
    except (RuntimeError, OSError, ValueError) as error:
        parser.exit(1, str(error) + "\n")
