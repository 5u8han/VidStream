"""Mirror a favorite into file metadata from an indexed, writable library."""

from contextlib import ExitStack
import ctypes
import errno
from hashlib import sha256
import json
import os
from pathlib import Path
import plistlib
import stat
import sys
import uuid


LABEL = "VidStream Favorite"
FINDER_KEY = b"com.apple.metadata:_kMDItemUserTags"
LINUX_KEY = "user.vidstream.favorite"
MARKER_DIR = ".vidstream-favorites"
FALLBACK_ERRORS = {errno.ENOTSUP, errno.EOPNOTSUPP, errno.ENOSYS, errno.EACCES, errno.EPERM}


def finder_tag(fd, favorite):
    api = ctypes.CDLL(None, use_errno=True)
    args = (ctypes.c_int, ctypes.c_char_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.c_int)
    api.fgetxattr.argtypes, api.fgetxattr.restype = args, ctypes.c_ssize_t
    api.fsetxattr.argtypes, api.fsetxattr.restype = args, ctypes.c_int
    length = api.fgetxattr(fd, FINDER_KEY, None, 0, 0, 0)
    tags = []
    if length == -1 and ctypes.get_errno() != errno.ENOATTR:
        raise OSError(ctypes.get_errno(), "Finder tags could not be read")
    if length > 1024 * 1024:
        raise ValueError("Finder tags are too large to edit safely")
    if length > 0:
        buffer = ctypes.create_string_buffer(length)
        length = api.fgetxattr(fd, FINDER_KEY, buffer, length, 0, 0)
        if length == -1:
            raise OSError(ctypes.get_errno(), "Finder tags changed during the request")
        tags = plistlib.loads(buffer.raw[:length])
        if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
            raise ValueError("The file's existing Finder tags could not be read safely")
    next_tags = [tag for tag in tags if tag.split("\n", 1)[0] != LABEL]
    if favorite:
        next_tags.append(LABEL + "\n6")
    if next_tags != tags:
        payload = plistlib.dumps(next_tags, fmt=plistlib.FMT_BINARY)
        if api.fsetxattr(fd, FINDER_KEY, payload, len(payload), 0, 0) == -1:
            raise OSError(ctypes.get_errno(), "Finder tag could not be written")


def linux_tag(fd, favorite):
    if favorite:
        os.setxattr(fd, LINUX_KEY, b"1")
    else:
        try:
            os.removexattr(fd, LINUX_KEY)
        except OSError as error:
            if error.errno != errno.ENODATA:
                raise


def portable_marker(parent, descriptor, filename, favorite):
    if descriptor is None:
        directory = parent / MARKER_DIR
        if favorite:
            directory.mkdir(mode=0o700, exist_ok=True)
        if not directory.exists():
            return
        if directory.is_symlink() or not directory.is_dir():
            raise ValueError("The favorite marker directory is invalid")
        _write_marker(directory, None, filename, favorite)
        return
    if favorite:
        try:
            os.mkdir(MARKER_DIR, mode=0o700, dir_fd=descriptor)
        except FileExistsError:
            pass
    try:
        marker_dir = os.open(MARKER_DIR, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=descriptor)
    except FileNotFoundError:
        return
    try:
        _write_marker(None, marker_dir, filename, favorite)
    finally:
        os.close(marker_dir)


def _write_marker(directory, descriptor, filename, favorite):
    key = sha256(os.fsencode(filename)).hexdigest()[:16]
    prefix = os.fsdecode(os.fsencode(filename)[:100]).rstrip(" .")
    key = prefix + "-" + key + ".json"
    temporary = "." + uuid.uuid4().hex
    if directory is not None:
        key, temporary = directory / key, directory / temporary
    if not favorite:
        try:
            os.unlink(key, dir_fd=descriptor)
        except FileNotFoundError:
            pass
        return
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=descriptor)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump({"file": filename, "favorite": True}, handle)
        os.replace(temporary, key, src_dir_fd=descriptor, dst_dir_fd=descriptor)
    finally:
        try:
            os.unlink(temporary, dir_fd=descriptor)
        except FileNotFoundError:
            pass


def write_favorite(root, relative, size, modified, favorite):
    parts = relative.split("/")
    if any(not part or part.startswith(".") or (os.name == "nt" and ("\\" in part or ":" in part)) for part in parts):
        raise ValueError("The media path is invalid")
    root = root.resolve(strict=True)
    original = root.joinpath(*parts)
    with ExitStack() as files:
        directory = None
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        if os.name != "nt":
            directory = os.open(root, flags | os.O_DIRECTORY)
            files.callback(os.close, directory)
            for part in parts[:-1]:
                directory = os.open(part, flags | os.O_DIRECTORY, dir_fd=directory)
                files.callback(os.close, directory)
            descriptor = os.open(parts[-1], flags, dir_fd=directory)
        else:
            if original.resolve(strict=True) != original:
                raise ValueError("The source is no longer at its indexed path")
            descriptor = os.open(original, flags)
        files.callback(os.close, descriptor)
        current = os.fstat(descriptor)
        if not stat.S_ISREG(current.st_mode) or current.st_size != size or abs(current.st_mtime_ns / 1e6 - modified) > 2:
            raise ValueError("The source changed since indexing")
        kind = "finder" if sys.platform == "darwin" else "xattr" if hasattr(os, "setxattr") else "marker"
        try:
            if kind == "finder":
                finder_tag(descriptor, favorite)
            elif kind == "xattr":
                linux_tag(descriptor, favorite)
        except OSError as error:
            if error.errno not in FALLBACK_ERRORS:
                raise
            kind = "marker"
        if kind == "marker" or not favorite:
            portable_marker(original.parent, directory, parts[-1], favorite)
        return kind


if __name__ == "__main__":
    folder, relative, size, modified, enabled = sys.argv[1:]
    try:
        print(write_favorite(Path(folder), relative, int(size), float(modified), enabled == "1"))
    except (OSError, ValueError, plistlib.InvalidFileException) as error:
        sys.exit(str(error))
