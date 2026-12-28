"""Make-believe data for the daemon benchmark. Every word is generated; nothing is read from a real history.
gen.py <run> files | rows  -- files: git projects and transcripts; rows: fills the migrated database."""
import json, random, sqlite3, subprocess, sys, uuid, pathlib, datetime
run = pathlib.Path(sys.argv[1]).resolve(); rnd = random.Random(7)
PROJECTS, CHATS = 6, 600
# chat index -> transcript megabytes. c0 is the long chat, c1..c11 are the other open sessions, the rest are short.
SIZE = {0: 40, 1: 12, 2: 8, 3: 6, 4: 5, 5: 4, 6: 3, 7: 2, 8: 2, 9: 1, 10: 1, 11: 1}
W = 'build test module index parser token cache worker queue route panel button layout signal table column value reader writer branch commit merge review window scroll event buffer stream batch record field owner state change request reply'.split()
words = lambda n: ' '.join(rnd.choice(W) for _ in range(n))
sid = lambda i: str(uuid.UUID(int=0xabc000000000 + i))
def ts(n): return (datetime.datetime(2026, 12, 1) + datetime.timedelta(seconds=n)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
def project(i): return run / f'project{i}'
def folder(p): return run / 'home/.claude/projects' / ''.join(c if c.isalnum() else '-' for c in str(p))
def md(): return f"## {words(4)}\n\n{words(60)}\n\n- {words(9)}\n- {words(9)}\n\n```ts\nconst {rnd.choice(W)} = {rnd.randint(1,99)};\n{words(12)}\n```\n\n| a | b |\n|---|---|\n| {words(2)} | {words(3)} |\n\n{words(80)}\n"
def transcript(i, cwd):
    path = folder(cwd) / (sid(i) + '.jsonl'); path.parent.mkdir(parents=True, exist_ok=True)
    limit = SIZE.get(i, 0.02) * 1e6; n = 0; size = 0; parent = None; t = 0
    base = dict(isSidechain=False, userType='external', cwd=str(cwd), sessionId=sid(i), version='2.1.353', gitBranch='main')
    with path.open('w') as f:
        def put(kind, message, **extra):
            nonlocal n, size, parent
            n += 1; u = str(uuid.UUID(int=(i << 64) + n + (1 << 100)))
            line = json.dumps(dict(parentUuid=parent, **base, type=kind, message=message, uuid=u, timestamp=ts(i * 60 + n), **extra), separators=(',', ':')) + '\n'
            f.write(line); size += len(line); parent = u
        def say(mid, block, stop): put('assistant', dict(id=mid, type='message', role='assistant', model='claude-opus-5-6', content=[block], stop_reason=stop, usage=dict(input_tokens=5, output_tokens=200, cache_read_input_tokens=90000, cache_creation_input_tokens=900)))
        while size < limit:
            t += 1
            put('user', dict(role='user', content=words(40)), promptId=f'p{i}-{t}', permissionMode='default')
            for k in range(rnd.randint(6, 18) if limit > 1e5 else 1):
                key = f'{i}_{t}_{k}'
                if k % 4 == 0: say('msg_' + key, dict(type='text', text=words(30)), None)
                kind = rnd.choice(['Bash', 'Read', 'Edit', 'Grep'])
                body = '\n'.join(words(9) for _ in range(rnd.randint(5, 160)))
                file = str(cwd / f'src/{rnd.choice(W)}.ts')
                inp = dict(Bash=dict(command='run ' + words(5), description=words(4)), Read=dict(file_path=file), Edit=dict(file_path=file, old_string=words(40), new_string=words(45)), Grep=dict(pattern=words(1), path=str(cwd)))[kind]
                res = dict(Bash=dict(stdout=body, stderr='', interrupted=False, isImage=False), Read=dict(type='text', file=dict(filePath=file, content=body, numLines=body.count('\n') + 1, startLine=1, totalLines=body.count('\n') + 1)), Edit=dict(filePath=file, oldString=inp.get('old_string'), newString=inp.get('new_string'), structuredPatch=[dict(oldStart=1, oldLines=3, newStart=1, newLines=3, lines=[' ' + words(8), '-' + words(8), '+' + words(8)])]), Grep=dict(mode='content', numFiles=3, filenames=[], content=body))[kind]
                say('msg_' + key, dict(type='tool_use', id='toolu_' + key, name=kind, input=inp), 'tool_use')
                put('user', dict(role='user', content=[dict(type='tool_result', tool_use_id='toolu_' + key, content=body if kind != 'Edit' else 'The file has been updated.')]), toolUseResult=res)
            say(f'msg_{i}_{t}_end', dict(type='text', text=md()), 'end_turn')
    return path, t
def insert(db, table, **row):
    cols = {r[1]: r for r in db.execute(f'pragma table_info({table})')}
    row = {k: v for k, v in row.items() if k in cols}
    missing = [c for c, r in cols.items() if r[3] and r[4] is None and c not in row]
    if missing: sys.exit(f'{table} needs {missing}')
    db.execute(f"insert into {table} ({','.join(row)}) values ({','.join('?' * len(row))})", list(row.values()))
def main():
    if sys.argv[2] == 'files':
        for d in ('instance', 'tmp', 'home/.claude', 'home/.codex'): (run / d).mkdir(parents=True, exist_ok=True)
        for i in range(PROJECTS):
            p = project(i); (p / 'src').mkdir(parents=True)
            for k in range(400): (p / f'src/file{k}.ts').write_text(words(80) + '\n')
            g = ['git', '-C', str(p), '-c', 'user.name=x', '-c', 'user.email=x@example.com']
            subprocess.run(['git', 'init', '-q', '-b', 'main', str(p)], check=True); subprocess.run(g + ['add', '.'], check=True); subprocess.run(g + ['commit', '-qm', 'first'], check=True)
            for k in range(12): (p / f'src/file{k}.ts').write_text(words(90) + '\n')
        for i in range(CHATS): path, t = transcript(i, project(i % PROJECTS)); i in (0, 1, 2) and print('chat', i, path.stat().st_size >> 20, 'MB', t, 'turns')
    else:
        db = sqlite3.connect(run / 'instance/mainframe.db')
        for i in range(PROJECTS): insert(db, 'projects', id=f'p{i}', name=f'Project {i}', path=str(project(i)), created_at=ts(0), last_opened_at=ts(i))
        for i in range(CHATS):
            cwd = project(i % PROJECTS); path = folder(cwd) / (sid(i) + '.jsonl'); when = (datetime.datetime(2026, 12, 26) - datetime.timedelta(minutes=17 * i)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
            insert(db, 'chats', id=f'c{i}', adapter_id='claude', project_id=f'p{i % PROJECTS}', title=words(5), claude_session_id=sid(i), status='active' if i < 400 else 'archived', created_at=when, updated_at=when, model='claude-opus-5-6', session_file_path=str(path), total_cost=1.0, total_tokens_input=1, total_tokens_output=1)
            insert(db, 'chat_native_sessions', id=f'n{i}', chat_id=f'c{i}', adapter_id='claude', native_session_id=sid(i), session_file_path=str(path), created_at=when, updated_at=when)
            insert(db, 'chat_segments', id=f's{i}', chat_id=f'c{i}', ordinal=0, native_session_ref=f'n{i}', kind='initial', created_at=when, updated_at=when)
        db.commit(); print('rows', db.execute('select count(*) from chats').fetchone()[0])
if __name__ == '__main__': main()
