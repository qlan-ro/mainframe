const STEP_LABEL = { todo: 'Queued', run: 'Running', done: 'Done', wait: 'Waiting for approval', denied: 'Denied' };
const AGENT_NAME = { branch: 'Atlas', specialist: 'Iris', fork: 'Atlas · your provider', direct: 'Claude Code', job: 'Claude Code' };
const KIND_TITLE = { branch: 'Branch from Project Home', direct: 'Direct session', job: 'Delegated job', fork: 'Private fork', specialist: 'Specialist job' };

function sessionAccess(s, who, loc) {
  const x = loc.sess;
  const owner = x.owner === who;
  const share = owner ? null : shareFor(s, x.id, who);
  const revoked = !owner && !share && s.projects[FN].shares.some((y) => y.sid === x.id);
  const allowed = owner || (!!share && isMember(s, who) && s.people[who].online);
  return { owner, share, revoked, allowed, reach: allowed && hostReachable(s, who, loc) };
}

function unreachableText(s, who, loc) {
  const where = loc.worker ? loc.worker.name : nameOf(loc.mac) + '’s Mac';
  if (!s.people[who].online) return 'You are offline. This session’s history lives on ' + where + '. ' + ({ running: 'The run continues there. ', approval: 'The run is waiting there for your approval. ' }[loc.sess.status] || '') + 'Reconnect to follow it.';
  return where + ' is offline, so this session is unavailable. Its history stays on ' + where + ' and comes back when it reconnects. Published artifacts are still available.';
}

function sessionStatus(x, reach) {
  if (!reach) return 'Unavailable';
  if (x.status === 'approval') return 'Needs approval';
  if (x.status === 'running') return x.paused ? 'Paused · host offline' : 'Running';
  if (x.status === 'stopped') return 'Stopped';
  if (x.status === 'done') return 'Finished';
  return x.busy ? 'Responding' : 'Idle';
}

function sessionView(s, who, b) {
  const me = s.people[who];
  if (me.route !== 'session' || !me.sid) return { ok: false };
  const loc = findSession(s, me.sid);
  if (!loc) return { ok: false };
  const x = loc.sess;
  const ac = sessionAccess(s, who, loc);
  if (!ac.allowed) return { ok: false, gone: true, goneText: ac.revoked ? nameOf(x.owner) + ' stopped sharing this session. Any fork you made stays yours.' : 'You don’t have access to this session.', forks: forksOf(s, who, x.id, b) };
  const where = loc.worker ? loc.worker.name + ' · ' + (loc.worker.kind === 'project' ? 'project worker' : 'personal worker') : (ac.owner ? 'This Mac' : nameOf(x.owner) + '’s Mac');
  const shares = s.projects[FN].shares.filter((y) => y.sid === x.id && !y.revoked);
  const status = sessionStatus(x, ac.reach);
  const canShare = s.projects[FN].cloud && ac.owner && x.kind !== 'fork' && (x.project || 'Fieldnotes') === 'Fieldnotes' && isMember(s, who);
  const start = x.messages[0]?.t ?? s.clock;
  return {
    ok: true, title: x.title, provider: AGENT_NAME[x.kind], location: loc.worker ? loc.worker.name : 'Local',
    day: (x.t < -1440 ? 'Earlier' : x.t < 0 ? 'Yesterday' : 'Today') + ', ' + hhmm(start),
    showMeta: x.kind !== 'direct' || !!loc.worker || !ac.owner || !ac.reach, project: x.project || 'Fieldnotes', kind: KIND_TITLE[x.kind] || 'Session', where, status,
    statusCls: status === 'Needs approval' ? 'chip chip-warn' : status === 'Running' || status === 'Responding' ? 'chip chip-live' : 'chip',
    runId: x.run ? x.run.id + ' · attempt ' + x.run.attempt : '', hasRun: !!x.run,
    reach: ac.reach, unreachable: !ac.reach, unreachableText: ac.reach ? '' : unreachableText(s, who, loc),
    readOnly: !ac.owner, viewerText: ac.owner ? '' : 'Shared by ' + nameOf(x.owner) + ' · read-only and live. You can’t send messages, approve or stop this run.',
    messages: ac.reach ? x.messages.map((m) => msgView(m, b, !ac.owner, AGENT_NAME[x.kind] || 'Agent')) : [],
    steps: ac.reach ? (x.steps || []).map((st) => ({ label: st.label, state: STEP_LABEL[st.state], cls: 'step step-' + st.state })) : [],
    hasSteps: ac.reach && (x.steps || []).length > 0,
    canShare, showShare: canShare && shares.length === 0, share: b.on('shareOpen', { sid: x.id }),
    isShared: ac.owner && shares.length > 0, sharedText: shares.map((y) => (y.scope === 'project' ? 'Shared with the project' : 'Shared with ' + nameOf(y.scope))).join(', '),
    revoke: b.on('shareRevoke', { sid: x.id }),
    canFork: !ac.owner && ac.reach, fork: b.on('fork', { sid: x.id }), forks: forksOf(s, who, x.id, b), hasForks: forksOf(s, who, x.id, b).length > 0,
    composer: ac.owner, draft: x.draft || '', input: b.val('sessionInput', { sid: x.id }), send: b.on('sessionSend', { sid: x.id }), key: b.key('sessionSend', { sid: x.id }),
    cant: !ac.reach || !(x.draft || '').trim() || x.status === 'running' || x.status === 'approval', busy: !!x.busy,
    placeholder: !ac.reach ? (s.people[who].online ? 'Unavailable while ' + (loc.worker ? loc.worker.name : nameOf(loc.mac) + '’s Mac') + ' is offline' : 'Unavailable until you reconnect') : x.status === 'running' ? 'The job is running' : 'Reply to the agent…',
  };
}

function forksOf(s, who, sid, b) {
  return s.people[who].sessions.filter((x) => x.forkOf === sid).map((x) => ({ title: x.title, on: b.on('nav', { route: 'session', sid: x.id }) }));
}

function freshView(s, who, b) {
  const me = s.people[who];
  const f = me.fresh;
  const targets = runTargets(s, who);
  const chosen = targets.find((t) => t.id === f.worker) || targets[0];
  return {
    prompt: f.prompt, input: b.val('freshSet', { field: 'prompt' }),
    targets: targets.map((t) => ({ id: t.id, label: t.label, hint: t.hint, disabled: !t.ok, sel: t.id === chosen.id, cls: 'target ' + cls(t.id === chosen.id, 'is-selected') + (t.ok ? '' : ' is-disabled'), pick: b.on('freshSet', { field: 'worker', value: t.id }) })),
    direct: { sel: f.mode === 'direct', cls: cls(f.mode === 'direct', 'is-pressed'), on: b.on('freshSet', { field: 'mode', value: 'direct' }) },
    job: { sel: f.mode === 'job', cls: cls(f.mode === 'job', 'is-pressed'), on: b.on('freshSet', { field: 'mode', value: 'job' }) },
    summary: (f.mode === 'job' ? 'Delegate a job to ' : 'Chat directly on ') + chosen.label + '. ' + (chosen.id === 'mac' ? 'Uses your provider accounts on this Mac.' : 'Uses the worker’s files, terminal and provider accounts.') + ' Private to you.',
    start: b.on('freshStart'), key: b.key('freshStart'), cant: !f.prompt.trim() || !chosen.ok,
    chips: [
      { label: 'Run the test suite and summarise failures', run: b.on('freshSet', { field: 'prompt', value: 'Run the test suite and summarise failures' }) },
      { label: 'Check the sync spec against the code', run: b.on('freshSet', { field: 'prompt', value: 'Check the sync spec against the code' }) },
    ],
    noWorkers: targets.length === 1,
    addWorker: b.on('nav', { route: 'account' }),
  };
}
