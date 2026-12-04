"""Media roots and native folder dialogs on the machine that runs Docker."""

import ctypes
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys


def media_roots():
    home = Path.home()
    candidates = [home / name for name in ("Movies", "Videos", "Pictures", "Music")]
    if sys.platform.startswith("linux"):
        parents = [Path("/mnt"), Path("/media"), Path("/run/media") / home.name]
        network_filesystems = {"cifs", "smb3", "nfs", "nfs4", "fuse.sshfs"}
        try:
            with open("/proc/self/mountinfo", encoding="utf-8", errors="surrogateescape") as table:
                for line in table:
                    fields = line.split()
                    if len(fields) < 7 or "-" not in fields:
                        continue
                    filesystem = fields[fields.index("-") + 1:]
                    value = re.sub(r"\\([0-7]{3})", lambda match: chr(int(match[1], 8)), fields[4])
                    location = Path(value)
                    if location in parents or any(parent in location.parents for parent in parents) or (filesystem and filesystem[0] in network_filesystems):
                        candidates.append(location)
        except OSError:
            pass
    elif sys.platform == "darwin":
        try:
            candidates.extend(path for path in Path("/Volumes").iterdir() if not path.is_symlink() and path.is_mount())
        except OSError:
            pass
    elif os.name == "nt":
        kernel = ctypes.windll.kernel32
        drives = kernel.GetLogicalDrives()
        for index in range(26):
            if drives & (1 << index):
                root = chr(65 + index) + ":\\"
                kind = kernel.GetDriveTypeW(root)
                if kind in (2, 4) or (kind == 3 and root[:2].casefold() != os.environ.get("SystemDrive", "C:").casefold()):
                    candidates.append(Path(root))
    return list(dict.fromkeys(candidates))


def dialog_kind():
    if sys.platform == "darwin" and shutil.which("osascript"):
        try:
            return "mac" if os.stat("/dev/console").st_uid == os.getuid() and os.getuid() != 0 else None
        except OSError:
            return None
    if os.name == "nt" and os.environ.get("SESSIONNAME", "").lower() != "services" and shutil.which("powershell.exe"):
        return "windows"
    if os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
        if shutil.which("zenity"):
            return "zenity"
        if shutil.which("kdialog"):
            return "kdialog"
    return None


def native_selection():
    kind = dialog_kind()
    prompt = "Choose media folders for VidStream"
    if kind == "mac":
        script = """const app = Application.currentApplication(); app.includeStandardAdditions = true;
function run() { try {
  const result = app.chooseFolder({withPrompt: 'Choose media folders for VidStream', multipleSelectionsAllowed: true});
  return JSON.stringify([].concat(result).map(folder => folder.toString()));
} catch (e) { if (e.errorNumber === -128) return '[]'; throw e; } }"""
        command = ["osascript", "-l", "JavaScript", "-e", script]
    elif kind == "windows":
        script = """
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
$picker = New-Object System.Windows.Forms.FolderBrowserDialog
$picker.Description = 'Choose a media folder for VidStream'
$picker.ShowNewFolderButton = $false
try {
  if ($picker.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    ConvertTo-Json -InputObject @($picker.SelectedPath) -Compress
  } else { '[]' }
} finally { $picker.Dispose() }
"""
        command = ["powershell.exe", "-NoProfile", "-STA", "-Command", script]
    elif kind == "zenity":
        command = ["zenity", "--file-selection", "--directory", "--title", prompt]
    elif kind == "kdialog":
        command = ["kdialog", "--title", prompt, "--getexistingdirectory"]
    else:
        raise ValueError("There is no graphical session on the Docker host. Use Browse host or Import folder CSV here.")
    try:
        result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180)
    except (OSError, subprocess.TimeoutExpired):
        raise ValueError("The host folder dialog could not open or timed out. Use Browse host or Import folder CSV.") from None
    if result.returncode == 1 and kind in ("zenity", "kdialog") and not result.stdout:
        return []
    if result.returncode:
        raise ValueError("The host desktop could not open the folder dialog. Use Browse host or Import folder CSV.")
    try:
        output = result.stdout.decode("utf-8")
        selected = json.loads(output) if kind in ("mac", "windows") else [output[:-1] if output.endswith("\n") else output]
    except (ValueError, UnicodeError):
        raise ValueError("The host desktop returned an unreadable path.") from None
    if (not isinstance(selected, list) or len(selected) > 256 or
            any(not isinstance(p, str) or not p or not Path(p).is_absolute() or
                any(ord(c) < 32 or ord(c) == 127 for c in p) for p in selected)):
        raise ValueError("Select up to 256 media directories with ordinary path characters.")
    return [Path(p) for p in selected]
