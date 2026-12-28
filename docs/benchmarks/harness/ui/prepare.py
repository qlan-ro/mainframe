"""Build one private run copy of the fixture: python3 prepare.py <run dir>.
Reads BENCH_FIXTURE (never writes to it) and BENCH_CHAT. See ../README.md for what the fixture holds."""
import os, shutil, sqlite3, subprocess, sys
from pathlib import Path

FIXTURE = Path(os.environ['BENCH_FIXTURE']).resolve()
CHAT = os.environ['BENCH_CHAT']
os.umask(0o077)


def main(run):
    if run.exists():
        shutil.rmtree(run)
    project = run / 'project'
    (run / 'tmp').mkdir(parents=True)
    project.mkdir()
    (run / 'instance').mkdir()
    subprocess.run(['git', 'init', '-q', project], check=True)
    source = sqlite3.connect((FIXTURE / 'instance/mainframe.db').as_uri() + '?mode=ro&immutable=1', uri=True)
    db = sqlite3.connect(run / 'instance/mainframe.db')
    source.backup(db)
    source.close()
    if not db.execute('select 1 from chats where id=?', (CHAT,)).fetchone():
        sys.exit(f'{CHAT} is not in the fixture')
    db.execute('update projects set path=?,parent_project_id=null where id in (select project_id from chats)',
               (str(project),))
    src = next((FIXTURE / 'home/.claude/projects').iterdir())
    dest = run / 'home/.claude/projects' / str(project).replace('/', '-')
    dest.parent.mkdir(parents=True)
    subprocess.run(['cp', '-Rc', str(src), str(dest)], check=True)
    for table, session in (('chats', 'claude_session_id'), ('chat_native_sessions', 'native_session_id')):
        db.execute(f"update {table} set session_file_path=?||'/'||{session}||'.jsonl' where session_file_path is not null",
                   (str(dest),))
    db.execute("update chats set worktree_path=null,scratch_path=null,process_state='idle'")
    db.commit()
    db.close()


main(Path(sys.argv[1]).resolve())
