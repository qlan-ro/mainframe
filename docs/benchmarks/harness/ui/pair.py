"""Several builds side by side: each has its own daemon, port, data copy and UI bundle.
All daemons stay up; browser sessions alternate between builds so machine noise hits them all.
    python3 pair.py prepare | first_switch | warm | reload | mem | loop | hold [rounds] [tag]
Needs BENCH_DIR (working folder outside the repo), BENCH_CHAT (the long chat's id) and, for prepare,
BENCH_FIXTURE. BENCH_ARMS picks the builds. See ../README.md."""
import json, os, sqlite3, subprocess, sys, time
import socket
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ['BENCH_DIR']).resolve()
CHAT = os.environ['BENCH_CHAT']
# A second long chat for `mem`, when the fixture has one.
LONG2 = os.environ.get('BENCH_CHAT2', 'bench-long2')
# A UI bundle has its daemon port built in, so each name keeps one port.
ALL_PORTS = dict(main=45236, build=45237, nov=45238, after=45239, keep=45240, fix=45241, mix=45243)
PORTS = {b: ALL_PORTS[b] for b in os.environ.get('BENCH_ARMS', 'main,build,after').split(',')}
UI = {b: os.environ.get('BENCH_UI_' + b.upper(), str(OUT / f'ui-{b}')) for b in PORTS}


def run_dir(b):
    return OUT / b / 'run'


def start(b):
    run = run_dir(b)
    (run / 'stop').unlink(missing_ok=True)
    env = dict(os.environ, BENCH_RUN=str(run), BENCH_PORT=str(PORTS[b]))
    p = subprocess.Popen([sys.executable, HERE / 'boot.py', OUT / f'bin/daemon-{b}'], env=env, stdout=subprocess.DEVNULL)
    for _ in range(300):
        if p.poll() is not None:
            sys.exit(f'{b} daemon exited')
        with socket.socket() as s:
            if s.connect_ex(('127.0.0.1', PORTS[b])) == 0:
                return p
        time.sleep(.1)
    sys.exit(f'{b} daemon did not bind')


def stop(b, p):
    (run_dir(b) / 'stop').touch()
    p.wait()


def browse(b, mode, data, case=None):
    env = dict(os.environ, BENCH_CHAT2=LONG2, BENCH_SCOPE='[data-kept-chat="open"] ' if b != 'main' else '',
               BENCH_LIST='plain' if b == 'nov' else 'virtual', BENCH_MODE=mode, BENCH_CASE=case or mode, BENCH_COUNT='1',
               BENCH_TRIAL=f'{b}-{time.time():.0f}', BENCH_DATA=str(data / f'{b}.jsonl'),
               BENCH_UI=UI[b], BENCH_PORT=str(PORTS[b]), BENCH_WK=str(OUT / 'bin/wkbench'))
    code = subprocess.run(['node', HERE / 'driver.cjs'], env=env).returncode
    if code:
        print('driver exit', code, b, mode)


def set_dates(b, small_newest):
    """The sidebar folds chats with no recent activity, so they get today's date. The newest one opens at boot."""
    now = time.time()
    iso = lambda t: time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(t))
    db = sqlite3.connect(run_dir(b) / 'instance/mainframe.db')
    for cid, age in ((CHAT, 7200 if small_newest else 3600), ('bench-small', 3600 if small_newest else 7200), (LONG2, 5400)):
        db.execute('update chats set updated_at=?, created_at=? where id=?', (iso(now - age), iso(now - age - 60), cid))
    db.commit()
    db.close()


def measure(group, rounds, tag, data):
    limit, end = float(os.environ.get('BENCH_LOAD', '5')), float(os.environ.get('BENCH_GATE_END', '0'))
    for i in range(rounds):
        while os.getloadavg()[0] >= limit and time.time() < end:
            time.sleep(3)
        line = f'{time.strftime("%H:%M:%S")} {tag} {group} round {i} load {os.getloadavg()[0]:.1f}'
        print(line, flush=True)
        with (OUT / 'rounds.log').open('a') as log:
            log.write(line + '\n')
        order = list(PORTS)[i % len(PORTS):] + list(PORTS)[:i % len(PORTS)]
        for b in (order if i // len(PORTS) % 2 == 0 else order[::-1]):
            browse(b, {'first_switch': 'first-switch'}.get(group, group), data)


def main():
    group = sys.argv[1]
    rounds, tag = int((sys.argv[2:] + ['10'])[0]), (sys.argv[3:] + ['main'])[0]
    if group == 'prepare':
        for b in PORTS:
            subprocess.run([sys.executable, HERE / 'prepare.py', run_dir(b)], check=True, stdout=subprocess.DEVNULL)
    data, scrap = OUT / 'data' / tag, OUT / 'data/unrecorded'
    data.mkdir(parents=True, exist_ok=True)
    scrap.mkdir(parents=True, exist_ok=True)
    for b in PORTS:
        set_dates(b, group == 'first_switch')
    procs = {}
    try:
        for b in PORTS:
            procs[b] = start(b)
        for b in PORTS:
            browse(b, 'first-switch' if group == 'first_switch' else 'cold', scrap, 'prime')
        if group == 'prepare':
            time.sleep(5)
        elif group == 'hold':
            print('up', flush=True)
            while not (OUT / 'hold-stop').exists():
                time.sleep(.5)
        else:
            measure(group, rounds, tag, data)
    finally:
        for b, p in procs.items():
            stop(b, p)
    print('done', *sys.argv[1:], 'load', os.getloadavg())


main()
