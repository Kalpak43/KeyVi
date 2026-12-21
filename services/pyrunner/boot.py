import os, sys, resource, runpy, sysconfig

root = os.path.realpath(os.getcwd())
gen = sys.argv[1]

def limit(r, v):
    try:
        resource.setrlimit(r, (v, v))
    except (ValueError, OSError):
        pass

limit(resource.RLIMIT_CPU, 40)
limit(resource.RLIMIT_AS, 2 << 30)
limit(resource.RLIMIT_FSIZE, 64 << 20)
limit(resource.RLIMIT_CORE, 0)

lib = set()
for k in ("stdlib", "platstdlib", "purelib", "platlib"):
    p = sysconfig.get_paths().get(k)
    if p:
        lib.add(os.path.realpath(p))
for p in sys.path:
    if p and os.path.isdir(p):
        lib.add(os.path.realpath(p))
lib.discard(os.path.realpath("/"))
READ = [root] + sorted(lib)
DEVICES = {"/dev/null", "/dev/urandom", "/dev/random"}

def inside(p, roots):
    if isinstance(p, int):
        return True
    if isinstance(p, bytes):
        p = os.fsdecode(p)
    p = os.path.realpath(os.path.join(root, os.fspath(p)))
    return p in DEVICES or any(p == r or p.startswith(r + os.sep) for r in roots)

BLOCKED_PREFIXES = ("subprocess.", "os.system", "os.exec", "os.posix_spawn", "os.spawn", "os.fork", "os.forkpty",
                    "os.kill", "os.killpg", "os.putenv", "os.unsetenv", "os.symlink", "os.link", "os.chroot",
                    "os.set", "pty.", "socket.", "ctypes.", "mmap.", "urllib.", "http.", "ftplib.", "smtplib.",
                    "poplib.", "imaplib.", "nntplib.", "telnetlib.", "webbrowser.", "sys.addaudithook",
                    "sys.remote_exec", "cpython.remote_debugger", "_posixsubprocess")
BLOCKED_MODULES = {"ctypes", "_ctypes", "_posixsubprocess", "mmap", "_multiprocessing"}
WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC
PATH_EVENTS = {"os.remove": 1, "os.rmdir": 1, "os.mkdir": 1, "os.chmod": 1, "os.chown": 1, "os.truncate": 1,
               "os.utime": 1, "shutil.rmtree": 1, "shutil.copyfile": 2, "shutil.copymode": 2, "shutil.copystat": 2,
               "shutil.copytree": 2, "shutil.move": 2, "shutil.chown": 1, "os.rename": 2, "os.replace": 2,
               "os.chdir": 1}

class Refused(PermissionError):
    pass

def hook(event, args):
    if event == "import":
        name = args[0] or ""
        if name.split(".")[0] in BLOCKED_MODULES:
            raise Refused("s2v generator: module '%s' is not available (no processes, sockets or native code)" % name)
        return
    if event.startswith(BLOCKED_PREFIXES):
        raise Refused("s2v generator: '%s' is not allowed (no processes, network or native code)" % event)
    if event == "open":
        p, mode, flags = args
        writing = (mode is not None and any(c in mode for c in "wax+")) or (mode is None and flags & WRITE_FLAGS)
        if writing:
            if not inside(p, [root]):
                raise Refused("s2v generator: writing outside the workspace is not allowed: %r" % (p,))
        elif not inside(p, READ):
            raise Refused("s2v generator: reading outside the workspace is not allowed: %r" % (p,))
        return
    if event in ("os.listdir", "os.scandir", "glob.glob", "os.walk"):
        if args and args[0] is not None and not inside(args[0], READ):
            raise Refused("s2v generator: listing outside the workspace is not allowed: %r" % (args[0],))
        return
    n = PATH_EVENTS.get(event)
    if n:
        for p in args[:n]:
            if p is not None and not isinstance(p, int) and not inside(p, [root]):
                raise Refused("s2v generator: '%s' outside the workspace is not allowed: %r" % (event, p))

for m in list(sys.modules):
    if m.split(".")[0] in BLOCKED_MODULES:
        del sys.modules[m]
import json
calls = {}
def profile(frame, event, arg):
    if event == "call":
        co = frame.f_code
        if co.co_filename.startswith(root) and not co.co_name.startswith("<"):
            k = co.co_name
            calls[k] = calls.get(k, 0) + 1

sys.addaudithook(hook)
sys.argv = [gen]
sys.path.insert(0, root)
sys.setprofile(profile)
try:
    runpy.run_path(os.path.join(root, gen), run_name="__main__")
finally:
    sys.setprofile(None)
    sys.stderr.write("\n@@S2V-CALLS@@" + json.dumps(calls) + "\n")
    sys.stderr.flush()
