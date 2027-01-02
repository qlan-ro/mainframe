"""Start the isolated benchmark daemon inside sandbox-exec and keep it until <run>/stop appears.
Outbound TCP is denied. ~/.claude, ~/.mainframe and ~/.codex are unreadable. Writes are confined to
the run directory. Only the daemon and git may be executed."""
import os, pathlib, socket, subprocess, sys, time

run = pathlib.Path(os.environ['BENCH_RUN']).resolve()
exe = pathlib.Path(sys.argv[1]).resolve()
port = int(os.environ['BENCH_PORT'])
real = pathlib.Path.home()


def guard():
    return subprocess.run(['/usr/bin/pgrep', '-x', 'SecurityAgent'], stdout=subprocess.DEVNULL).returncode == 0


if guard():
    sys.exit('SecurityAgent present before boot')
with socket.socket() as s:
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(('127.0.0.1', port))
# /usr/bin/git is a shim that execs the developer-tools git; without the second path every git call fails
developer = '/Applications/Xcode.app/Contents/Developer/usr'
execs = (f'(literal "{exe}") (literal "/usr/bin/git") (subpath "{developer}/bin") '
         f'(subpath "{developer}/libexec/git-core")')
writes = (f'(subpath "{run}/instance")(subpath "{run}/tmp")(literal "/dev/null")'
          '(regex #"^/private/var/folders/.*/T/xcrun_db")')
profile = f'''(version 1)(allow default)
(deny process-exec)(allow process-exec {execs})
(deny network-outbound (remote tcp))
(deny file-read* (subpath "{real}/.claude") (subpath "{real}/.mainframe") (subpath "{real}/.codex"))
(deny file-write*)(allow file-write* {writes})
'''
env = dict(HOME=str(run / 'home'), TMPDIR=str(run / 'tmp'), PATH='/usr/bin:/bin', SHELL='/bin/false',
           MAINFRAME_DATA_DIR=str(run / 'instance'), DAEMON_PORT=str(port),
           MAINFRAME_DEV_ORIGINS=f'http://127.0.0.1:{port + 1000}')  # where driver.cjs and profile.cjs serve the UI
with open(os.devnull, 'wb') as sink:
    child = subprocess.Popen(['/usr/bin/sandbox-exec', '-p', profile, str(exe)], env=env, cwd=run / 'project',
                             stdout=sink, stderr=sink)
    try:
        while child.poll() is None:
            if guard():
                print('SecurityAgent detected during isolated boot')
                break
            if (run / 'stop').exists():
                break
            time.sleep(.1)
    finally:
        if child.poll() is None:
            child.terminate()
        try:
            child.wait(timeout=8)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
print('daemon exit', child.returncode)
