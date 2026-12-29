"""A made-up fixture for the UI benchmark, so nothing is read from a real history: python3 ui/gen.py <fixture dir>.
Chats `bench-long` and `bench-long2` hold generated turns, `bench-small` is empty. BENCH_CHAT is then `bench-long`.
Needs a daemon at BENCH_DIR/bin/daemon-main, which creates the database. See ../README.md."""
import os, sqlite3, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'daemon'))
import gen  # noqa: E402  (reads the fixture folder from argv)

LONG = {'bench-long': 0, 'bench-long2': 1}
gen.SIZE = {0: 12, 1: 12}
table = gen.md
gen.md = lambda: '\n'.join(table() for _ in range(3)) + ''.join(f'{n}. {gen.words(14)}\n' for n in range(1, 8))


def create_database(run):
    for folder in ('instance', 'tmp', 'project', 'home/.claude'):
        (run / folder).mkdir(parents=True)
    env = dict(os.environ, BENCH_RUN=str(run), BENCH_PORT='45249')
    daemon = subprocess.Popen([sys.executable, HERE / 'boot.py', Path(os.environ['BENCH_DIR']) / 'bin/daemon-main'], env=env)
    time.sleep(5)
    (run / 'stop').touch()
    daemon.wait()


def main():
    run = gen.run
    create_database(run)
    db = sqlite3.connect(run / 'instance/mainframe.db')
    now = gen.ts(0)
    project = run / 'project'
    gen.insert(db, 'projects', id='p0', name='Bench', path=str(project), created_at=now, last_opened_at=now)
    for chat, i in LONG.items():
        path, turns = gen.transcript(i, project)
        ref = dict(session_file_path=str(path), created_at=now, updated_at=now, adapter_id='claude')
        gen.insert(db, 'chats', id=chat, project_id='p0', title=chat, claude_session_id=gen.sid(i), status='active',
                   model='claude-opus-5-6', total_cost=1.0, total_tokens_input=1, total_tokens_output=1, **ref)
        gen.insert(db, 'chat_native_sessions', id=f'n{i}', chat_id=chat, native_session_id=gen.sid(i), **ref)
        gen.insert(db, 'chat_segments', id=f's{i}', chat_id=chat, ordinal=0, native_session_ref=f'n{i}', kind='initial',
                   created_at=now, updated_at=now)
        print(chat, turns, 'turns', path.stat().st_size >> 20, 'MB')
    gen.insert(db, 'chats', id='bench-small', adapter_id='claude', project_id='p0', title='bench-small', status='active',
               created_at=now, updated_at=now, model='claude-opus-5-6', total_cost=0, total_tokens_input=0,
               total_tokens_output=0)
    db.commit()


main()
