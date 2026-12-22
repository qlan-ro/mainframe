const STEP_LABEL = { todo: 'Queued', run: 'Running', done: 'Done', wait: 'Waiting for approval', denied: 'Denied' };
const AGENT_NAME = { branch: 'Atlas', specialist: 'Iris', fork: 'Atlas · your provider', direct: 'Claude Code', job: 'Claude Code' };
const KIND_TITLE = { branch: 'Branch from Project Home', direct: 'Direct session', job: 'Delegated job', fork: 'Private fork', specialist: 'Specialist job' };

function sessionAccess(s, who, loc, pocket = false) {
  const x = loc.sess;
  const owner = x.owner === who;
  const pj = s.projects[x.pid];
  const share = owner ? null : shareFor(s, x.id, who);
  const revoked = !owner && !share && !x.sharedBot;
  const hasWorker = !loc.worker || (loc.worker.kind === 'personal' && !owner) || canUse(s, who, loc.worker);
  const member = pocket ? isMember(s, who, pj) : access(s, who, x.pid).member;
  const viewer = member && (pocket || s.people[who].online) && !!(share || x.sharedBot);
  const allowed = !pj?.deleted && hasWorker && (owner ? !x.sharedBot || member : viewer);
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
  const pj = s.projects[x.pid];
  const shares = pj.shares.filter((y) => y.sid === x.id && !y.revoked);
  const status = sessionStatus(x, ac.reach);
  const canShare = pj.cloud && ac.owner && !x.sharedBot && !x.moved && ac.reach && access(s, who, x.pid).live;
  const start = x.messages[0]?.t ?? s.clock;
  return {
    transcriptClass: x.botId ? 'simple-chat' : 'agent-chat', ok: true, title: x.title, actions: b.ops(sessionOptions(s, who, loc, ac, shares)), provider: x.modelName || x.model || 'Claude Code', location: loc.worker ? loc.worker.name : 'Local',
    day: (x.t < -1440 ? 'Earlier' : x.t < 0 ? 'Yesterday' : 'Today') + ', ' + hhmm(start),
    project: x.project || 'Fieldnotes', folder: x.folder ? folderKey(me, x) : x.project, kind: x.sharedBot ? 'Shared bot · ' + x.agent : x.agent || KIND_TITLE[x.kind] || 'Session', where, status,
    reach: ac.reach, unreachable: !ac.reach, unreachableText: ac.reach ? '' : unreachableText(s, who, loc),
    readOnly: !ac.owner, viewerText: ac.owner ? '' : 'Shared by ' + nameOf(x.owner) + ' · read-only and live. You can’t send messages, approve or stop this run.',
    messages: ac.reach ? x.messages.map((m) => msgView(!ac.owner && m.who === 'me' ? { ...m, who: 'quoted', name: nameOf(x.owner) } : m, b, !ac.owner || x.moved, x.agent || x.model || AGENT_NAME[x.kind] || 'Agent')) : [],
    steps: ac.reach ? (x.steps || []).map((st) => ({ label: st.label, state: STEP_LABEL[st.state], cls: 'step step-' + st.state })) : [],
    hasSteps: ac.reach && (x.steps || []).length > 0,
    showShare: canShare && shares.length === 0, share: b.on('shareOpen', { sid: x.id }),
    isShared: ac.owner && shares.length > 0, sharedText: shares.map((y) => (y.scope === 'project' ? 'Shared with the project' : 'Shared with ' + nameOf(y.scope))).join(', '),
    revoke: b.on('shareRevoke', { sid: x.id }),
    canFork: !!ac.share && ac.reach, fork: b.on('fork', { sid: x.id }), forks: forksOf(s, who, x.id, b), hasForks: forksOf(s, who, x.id, b).length > 0,
    composer: ac.owner && !x.moved, draft: x.draft || '', input: b.val('sessionInput', { sid: x.id }), send: b.on('sessionSend', { sid: x.id }), key: b.key('sessionSend', { sid: x.id }),
    cant: x.busy || !ac.reach || !(x.draft || '').trim() || x.status === 'running' || x.status === 'approval', busy: !!x.busy && !x.messages.at(-1)?.streaming,
    placeholder: !ac.reach ? (s.people[who].online ? 'Unavailable while ' + (loc.worker ? loc.worker.name : nameOf(loc.mac) + '’s Mac') + ' is offline' : 'Unavailable until you reconnect') : x.status === 'running' ? 'The job is running' : x.botId ? 'Message ' + x.agent + '…' : 'Reply to the agent…',
  };
}

function forksOf(s, who, sid, b) {
  return s.people[who].sessions.filter((x) => x.forkOf === sid).map((x) => ({ title: x.title, on: b.on('nav', { route: 'session', sid: x.id }) }));
}

function freshView(s, who, b) {
  const me = s.people[who];
  const f = me.fresh;
  const targets = runTargets(s, who);
  const chosen = targets.find(t => t.id === f.worker);
  if (!chosen) targets.push({ id: f.worker, label: 'Previous worker', ok: false });
  const bot = visibleBots(s, who, me.pid).find(v => v.id === f.botId);
  const projects = projectOptions(s, who);
  const unpicked = !!f.unpicked;
  const title = unpicked || me.pid === NONE ? 'What’s next?' : bot ? bot.name : 'What’s next for ' + currentProjectName(s, who) + '?';
  const folders = (me.folders[me.pid] || []).map(label => ({ label, value: label }));
  const ready = providerReady(s, f) && chosen?.ok && (!f.botId || bot) && (me.pid === NONE || access(s, who).live);
  return {
    ...welcomeRows(s, who, b), initial: unpicked || me.pid === NONE ? '–' : (bot?.name || currentProjectName(s, who))[0],
    prompt: f.prompt, input: b.val('freshSet', { field: 'prompt' }),
    title, placeholder: bot ? 'Message ' + bot.name + '…' : 'Ask anything, @ to mention, / for actions', free: !f.botId,
    targets: targets.map(t => ({ ...t, label: t.label + (!t.ok ? ' · unavailable' : '') })),
    worker: f.worker, choose: b.val('freshSet', { field: 'worker' }),
    showFolders: !!folders.length, folders, folder: f.folder || '', selectFolder: b.val('freshSet', { field: 'folder' }),
    setup: f.folder && !folderKnown(me, f), connect: b.on('connectFolder'),
    summary: unpicked ? (projects.length ? 'Choose a project to get started.' : 'Add a project or start without one.') : !providerReady(s, f) ? 'Choose a signed-in provider on this worker.' : !ready ? 'Worker unavailable. Your draft is here.' : (bot?.shared ? 'Shared with project worker members' : 'Private to you') + ' · ' + chosen.label,
    start: b.on('freshStart'), key: b.key('freshStart'), cant: !f.prompt.trim() || !ready || !!(f.folder && !folderKnown(me, f)),
    selected: !unpicked, unpicked, project: f.unpicked ? '' : me.pid, pickProject: b.val('chooseProject'),
    projects, showPicker: !f.botId && projects.length > 0, noProject: NONE,
    add: b.on('addProject'), empty: !projects.length, direct: b.on('newChat', { pid: NONE }),
  };
}
