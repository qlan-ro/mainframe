function providerReady(s, f) {
  return f.worker === 'mac' || s.workers.find(w => w.id === f.worker)?.providers.some(v => v.label === (f.model || 'Claude Code') && v.state === 'ready');
}

function canRespond(s, p, loc) {
  if (loc?.sess.status !== 'approval' || loc.sess.owner !== p.who) return false;
  if (p.pocket) return phoneWorkers(s, p.who).some(w => w.id === loc.worker?.id && w.connected);
  return sessionAccess(s, p.who, loc).reach;
}

function runTargets(s, who) {
  const me = s.people[who];
  const acc = access(s, who);
  const list = [{ id: 'mac', label: 'This Mac', hint: PEOPLE[who].mac, ok: true }];
  s.workers.forEach((w) => {
    const mine = w.kind === 'personal' && canUse(s, who, w);
    const proj = w.kind === 'project' && w.pid === me.pid && canUse(s, who, w) && acc.live;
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
  attachFile(s, { who }) {
    const me = s.people[who], f = me.fresh;
    form(me, 'Attach a file', 'Simulate sending just this file with your next message. Use fictional text.',
      [fieldDef('File name', f.attachment?.name || 'brief.md'), fieldDef('Text', f.attachment?.body || 'Lauch on 20 January.', null, true)], 'Attach', (name, body) => {
        if (!name || !body) return 'Enter a file name and its text.';
        f.attachment = { name, body };
      });
  },
  freshSet(s, p) { s.people[p.who].fresh[p.field] = p.value; },
  freshStart(s, p) {
    const me = s.people[p.who];
    const f = me.fresh;
    const prompt = f.prompt.trim();
    const target = runTargets(s, p.who).find((x) => x.id === f.worker);
    const bot = visibleBots(s, p.who, me.pid).find(v => v.id === f.botId);
    if (f.unpicked || !prompt || !providerReady(s, f) || !target?.ok || (f.botId && (!bot || bot.worker !== f.worker))) return;
    if (me.pid !== NONE && !access(s, p.who).live) return;
    if (f.folder && !folderKnown(me, f)) return toast(s, p.who, 'Select an available working folder first.');
    if (bot?.shared && f.attachment) return toast(s, p.who, 'Use a private session for file attachments.');
    const w = s.workers.find((x) => x.id === target.id);
    const where = w ? w.name : 'This Mac';
    const sid = nextId(s, 's');
    const job = !bot && /^delegate\b/i.test(prompt);
    const short = prompt.length > 34 ? prompt.slice(0, 33).replace(/\s+\S*$/, '') + '…' : prompt;
    const x = {
      id: sid, pid: me.pid, botId: bot?.id, sharedBot: !!bot?.shared, agent: bot?.name, folder: f.folder, model: f.model, modelName: f.modelName, effort: f.effort, permission: f.permission,
      project: currentProjectName(s, p.who), title: (job ? 'Job · ' : '') + short, kind: job ? 'job' : 'direct', owner: p.who, worker: w ? w.id : 'mac', t: s.clock,
      status: job ? 'running' : 'idle', steps: job ? jobSteps(where) : [], draft: '',
      run: job ? { id: 'r-' + (1000 + s.seq), attempt: 1 } : null,
      messages: [msg(s, 'me', prompt)],
    };
    (w ? w.sessions : me.sessions).unshift(x);
    if (f.attachment) {
      x.attachment = f.attachment;
      x.messages.unshift(msg(s, 'note', f.attachment.name + ' · ' + f.attachment.body));
      f.attachment = null;
    }
    f.prompt = '';
    me.info = false;
    me.route = 'session';
    me.sid = sid;
    if (w) logCloud(s, nameOf(p.who) + ' started ' + (job ? 'job ' + x.run.id : 'a session') + ' on ' + where);
    if (job) later(s, 900, 'runTick', { sid });
    else startReply(s, x, prompt);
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
    if (!canRespond(s, p, loc)) return;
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
    if (!canRespond(s, p, loc)) return;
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
  const reportId = nextId(s, 'report');
  owner.priv.push({ id: reportId, project: x.pid, worker: x.worker, title: 'Test run report', kind: 'md', t: s.clock, body: '# Test run report\n\n- 212 passed\n- 2 failed in sync/merge.spec\n\n## Next step\n- Fix the merge order for offline edits' });
  x.messages.push(msg(s, 'agent', '212 tests passed and 2 failed in sync/merge.spec. I saved a private report. It isn’t published.', [
    { label: 'Open the report', type: 'nav', arg: { route: 'artifact', art: reportId } },
  ]));
  logCloud(s, (loc.worker ? loc.worker.name : 'This Mac') + ': ' + x.run.id + ' finished · attempt ' + x.run.attempt);
}

function resumeRuns(s) {
  allSessions(s).forEach((loc) => {
    const x = loc.sess;
    if (x.pendingReply && loc.worker?.online) { later(s, 0, 'sessionReply', x.pendingReply); delete x.pendingReply; }
    if (!x.paused || x.status !== 'running') return;
    const up = loc.worker ? loc.worker.online : s.people[loc.mac].online;
    if (!up) return;
    x.paused = false;
    x.messages.push(msg(s, 'note', 'Reconnected. ' + x.run.id + ' continues as attempt ' + x.run.attempt + '. Nothing was started twice.'));
    later(s, 900, 'runTick', { sid: x.id });
  });
}
