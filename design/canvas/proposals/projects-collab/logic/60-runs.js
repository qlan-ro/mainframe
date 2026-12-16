function runTargets(s, who) {
  const me = s.people[who];
  const acc = access(s, who);
  const list = [{ id: 'mac', label: 'This Mac', hint: PEOPLE[who].mac, ok: true }];
  s.workers.forEach((w) => {
    const mine = w.kind === 'personal' && w.owner === who;
    const proj = w.kind === 'project' && acc.member && acc.live;
    if (!mine && !proj) return;
    const ok = w.status === 'ready' && w.online && me.online;
    const why = !me.online ? 'you are offline' : !w.online ? 'offline' : w.status !== 'ready' ? 'setup not finished' : '';
    list.push({ id: w.id, label: w.name, hint: (mine ? 'Personal' : 'Project') + ' worker · ' + w.server + (why ? ' · ' + why : ''), ok });
  });
  return list;
}

function jobSteps(where) {
  return [
    { label: 'Check out main at 4f2a91c on ' + where, state: 'todo' },
    { label: 'Install dependencies with npm ci', state: 'todo', approval: true },
    { label: 'Run the test suite · 214 tests', state: 'todo' },
    { label: 'Summarise the results', state: 'todo' },
  ];
}

Object.assign(ACTIONS, {
  freshSet(s, p) { s.people[p.who].fresh[p.field] = p.value; },
  freshStart(s, p) {
    const me = s.people[p.who];
    const f = me.fresh;
    const prompt = f.prompt.trim();
    const target = runTargets(s, p.who).find((x) => x.id === f.worker) || runTargets(s, p.who)[0];
    if (!prompt || !target.ok) return;
    const w = s.workers.find((x) => x.id === target.id);
    const where = w ? w.name : 'This Mac';
    const sid = nextId(s, 's');
    const short = prompt.length > 34 ? prompt.slice(0, 33).replace(/\s+\S*$/, '') + '…' : prompt;
    const x = {
      id: sid, project: access(s, p.who).proj ? 'Fieldnotes' : 'Pressbook', title: (f.mode === 'job' ? 'Job · ' : '') + short, kind: f.mode, owner: p.who, worker: w ? w.id : 'mac', t: s.clock,
      status: f.mode === 'job' ? 'running' : 'idle', steps: f.mode === 'job' ? jobSteps(where) : [], draft: '',
      run: { id: 'r-' + (1000 + s.seq), attempt: 1 },
      messages: [msg(s, 'note', (f.mode === 'job' ? 'Delegated job on ' : 'Direct session on ') + where + '. Private to you. History stays on ' + where + '.'), msg(s, 'me', prompt)],
    };
    (w ? w.sessions : me.sessions).unshift(x);
    f.prompt = '';
    me.route = 'session';
    me.sid = sid;
    logCloud(s, nameOf(p.who) + ' started ' + (f.mode === 'job' ? 'job ' + x.run.id : 'a session') + ' on ' + where);
    if (f.mode === 'job') later(s, 900, 'runTick', { sid });
    else { x.busy = true; later(s, 900, 'sessionReply', { sid }); }
  },
  runTick(s, p) {
    const loc = findSession(s, p.sid);
    if (!loc || loc.sess.status !== 'running') return;
    const x = loc.sess;
    const down = loc.worker ? !loc.worker.online : !s.people[loc.mac].online;
    if (down) { x.paused = true; return; }
    const step = x.steps.find((st) => st.state !== 'done');
    if (!step) { finishRun(s, loc); return; }
    if (step.approval && !step.approved) { askApproval(s, loc, step); return; }
    step.state = step.state === 'run' ? 'done' : 'run';
    later(s, 700, 'runTick', p);
  },
  approve(s, p) {
    const loc = findSession(s, p.sid);
    if (!loc || loc.sess.status !== 'approval' || !hostReachable(s, p.who, loc)) return;
    const step = loc.sess.steps.find((st) => st.state === 'wait');
    step.approved = true;
    step.state = 'run';
    loc.sess.status = 'running';
    loc.sess.messages.forEach((m) => { if (m.ask) { m.acts = []; m.note = 'Approved by ' + nameOf(p.who) + ' at ' + hhmm(s.clock); m.ask = false; } });
    logCloud(s, (loc.worker ? loc.worker.name : 'This Mac') + ': ' + loc.sess.run.id + ' approved, runs once');
    later(s, 900, 'runTick', { sid: p.sid });
  },
  deny(s, p) {
    const loc = findSession(s, p.sid);
    if (!loc || loc.sess.status !== 'approval') return;
    const step = loc.sess.steps.find((st) => st.state === 'wait');
    step.state = 'denied';
    loc.sess.status = 'stopped';
    loc.sess.messages.forEach((m) => { if (m.ask) { m.acts = []; m.note = 'Denied by ' + nameOf(p.who) + ' · nothing was installed'; m.ask = false; } });
  },
});

function askApproval(s, loc, step) {
  const x = loc.sess;
  if (x.status === 'approval') return;
  step.state = 'wait';
  x.status = 'approval';
  const where = loc.worker ? loc.worker.name : 'This Mac';
  x.messages.push(msg(s, 'agent', 'Needs approval: run npm ci on ' + where + '. It downloads packages into this job’s working directory.', [
    { label: 'Approve once', type: 'approve', arg: { sid: x.id }, kind: 'primary' },
    { label: 'Deny', type: 'deny', arg: { sid: x.id } },
  ], { ask: true }));
  logCloud(s, where + ': ' + x.run.id + ' is waiting for approval');
}

function finishRun(s, loc) {
  const x = loc.sess;
  x.status = 'done';
  const owner = s.people[x.owner];
  if (x.kind === 'specialist') {
    x.messages.push(msg(s, 'agent', 'Review done. Moss on paper white passes at 5.2:1. Clay on paper white passes at 4.6:1. Keep clay for warnings only.'));
    owner.coord.push(msg(s, 'agent', 'Iris finished the palette review. Both colours pass contrast. Keep clay for warnings only.', [
      { label: 'Open Iris session', type: 'nav', arg: { route: 'session', sid: x.id } },
    ]));
    return;
  }
  owner.priv = owner.priv.filter((a) => a.id !== 'test-report');
  owner.priv.push({ id: 'test-report', title: 'Test run report', kind: 'md', t: s.clock, body: '# Test run report\n\n- 212 passed\n- 2 failed in sync/merge.spec\n\n## Next step\n- Fix the merge order for offline edits' });
  x.messages.push(msg(s, 'agent', '212 tests passed and 2 failed in sync/merge.spec. I saved a private report. It isn’t published.', [
    { label: 'Open the report', type: 'nav', arg: { route: 'artifact', art: 'test-report' } },
  ]));
  logCloud(s, (loc.worker ? loc.worker.name : 'This Mac') + ': ' + x.run.id + ' finished · attempt ' + x.run.attempt);
}

function resumeRuns(s) {
  allSessions(s).forEach((loc) => {
    const x = loc.sess;
    if (!x.paused || x.status !== 'running') return;
    const up = loc.worker ? loc.worker.online : s.people[loc.mac].online;
    if (!up) return;
    x.paused = false;
    x.messages.push(msg(s, 'note', 'Reconnected. ' + x.run.id + ' continues as attempt ' + x.run.attempt + '. Nothing was started twice.'));
    later(s, 900, 'runTick', { sid: x.id });
  });
}
