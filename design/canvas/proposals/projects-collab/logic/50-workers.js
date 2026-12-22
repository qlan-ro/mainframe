const PROVIDERS = { claude: 'Claude Code', codex: 'Codex' };

function canAddProjectWorker(s, who) {
  const me = s.people[who], pj = s.projects[me.pid];
  return pj.cloud && pj.owner === who && access(s, who).live;
}

function setupSteps(s, d) {
  const server = s.servers.find((x) => x.id === d.server);
  const host = server ? server.host : d.host.trim();
  const names = Object.keys(d.providers).filter((k) => d.providers[k]).map((k) => PROVIDERS[k]).join(' and ');
  return [
    { id: 'connect', label: 'Connect to ' + host, state: 'run' },
    { id: 'daemon', label: server && server.daemon ? 'Mainframe daemon already running · reused' : 'Install and start the Mainframe daemon', state: 'todo' },
    { id: 'pair', label: d.access === 'personal' ? 'Pair ' + d.name.trim() + ' with this Mac' : 'Register ' + d.name.trim() + ' with Mainframe Cloud', state: 'todo' },
    { id: 'cli', label: 'Install the ' + names + ' CLI', state: 'todo' },
    { id: 'auth', label: 'Sign in to each provider', state: 'todo' },
    { id: 'verify', label: 'Check that each provider responds', state: 'todo' },
  ];
}

function wizard(s, who) { const d = s.people[who].dialog; return d && d.kind === 'worker' ? d : null; }

function registerWorker(s, who, d) {
  if (d.wid) return;
  let server = s.servers.find((x) => x.id === d.server);
  if (!server) {
    server = { id: nextId(s, 'srv'), host: d.host.trim(), os: 'Ubuntu 24.04', owner: who, daemon: true };
    s.servers.push(server);
    d.server = server.id;
  }
  server.daemon = true;
  d.wid = nextId(s, 'w');
  s.workers.push({
    id: d.wid, pid: s.people[who].pid, name: d.name.trim(), kind: d.access, owner: who, server: server.host, online: true, status: 'setup', sessions: [],
    providers: Object.keys(d.providers).filter((k) => d.providers[k]).map((k) => ({ id: k, label: PROVIDERS[k], state: 'pending' })),
  });
  logCloud(s, (d.access === 'project' ? 'Project worker ' : 'Personal worker ') + d.name.trim() + ' registered once on ' + server.host);
}

function finishAuthIfSettled(s, who, d) {
  const chosen = Object.keys(d.providers).filter((k) => d.providers[k]);
  const states = chosen.map((k) => d.auth[k]);
  const step = d.progress.find((x) => x.id === 'auth');
  if (!step || step.state !== 'wait' || states.some((x) => x === 'todo' || x === 'waiting')) return;
  if (!states.includes('ready')) { d.error = 'No provider is signed in yet. Sign in to at least one to finish setup.'; return; }
  d.error = '';
  step.state = 'done';
  d.progress.find((x) => x.id === 'verify').state = 'run';
  later(s, 700, 'wzTick', { who, token: d.token });
}

Object.assign(ACTIONS, {
  workerOpen(s, p) {
    const me = s.people[p.who];
    const project = p.kind === 'project';
    const canShare = canAddProjectWorker(s, p.who);
    if (project && !canShare) return;
    const mine = s.servers.filter((x) => x.owner === p.who);
    me.dialog = {
      kind: 'worker', pid: project ? me.pid : null, step: canShare ? 'access' : 'server', access: project ? 'project' : 'personal', server: mine.length ? mine[0].id : 'new',
      host: p.who === 'james' ? 'build-01.fieldnotes.example' : 'olivia-mini.local', name: project ? 'Studio Server' : p.who + '-studio',
      authOk: false, providers: { claude: true, codex: true }, auth: {}, progress: [], error: '', token: 0, wid: '',
    };
  },
  wzSet(s, p) {
    const d = wizard(s, p.who);
    if (p.field === 'access' && p.value === 'project' && !canAddProjectWorker(s, p.who)) return;
    d[p.field] = p.value;
    d.error = '';
    if (p.field === 'access') {
      d.pid = p.value === 'project' ? s.people[p.who].pid : null;
      d.name = p.value === 'project' ? 'Studio Server' : p.who + '-studio';
    }
  },
  wzToggle(s, p) { const d = wizard(s, p.who); if (p.field === 'authOk') d.authOk = !d.authOk; else d.providers[p.field] = !d.providers[p.field]; d.error = ''; },
  wzBack(s, p) { const d = wizard(s, p.who); d.step = { server: 'access', providers: 'server' }[d.step] || d.step; d.error = ''; },
  wzNext(s, p) {
    const d = wizard(s, p.who);
    if (d.step === 'access') { d.step = 'server'; return; }
    if (d.step === 'server') {
      if (!d.name.trim()) { d.error = 'Name the worker.'; return; }
      if (s.workers.some(w => !w.retired && w.name === d.name.trim() && canUse(s, p.who, w))) { d.error = 'Choose a different worker name.'; return; }
      if (d.server === 'new' && (!d.host.trim() || !d.authOk)) { d.error = 'Enter the server address and allow Mainframe to set it up.'; return; }
      d.step = 'providers';
      return;
    }
    if (d.step === 'providers') {
      if (!d.providers.claude && !d.providers.codex) { d.error = 'Choose at least one provider.'; return; }
      d.step = 'setup';
      d.progress = setupSteps(s, d);
      Object.keys(d.providers).forEach((k) => { if (d.providers[k]) d.auth[k] = 'todo'; });
      d.token = s.seq + 1;
      s.seq += 1;
      later(s, 700, 'wzTick', { who: p.who, token: d.token });
    }
  },
  wzTick(s, p) {
    const d = wizard(s, p.who);
    if (!d || d.token !== p.token || d.step !== 'setup') return;
    const step = d.progress.find((x) => x.state === 'run');
    if (!step) return;
    if (step.id === 'pair' && d.access === 'project' && !canAddProjectWorker(s, p.who)) { d.error = 'Reconnect to the project and try again.'; step.state = 'fail'; return; }
    if (step.id === 'pair' && s.failPairing) {
      step.state = 'fail';
      s.failPairing = false;
      d.error = 'Registration timed out. The daemon is installed, but no worker was registered. Retry continues from this step.';
      logCloud(s, 'Setup on ' + (s.servers.find((x) => x.id === d.server) || d).host + ' stopped at registration · nothing registered');
      return;
    }
    if (step.id === 'pair') registerWorker(s, p.who, d);
    if (step.id === 'auth') { step.state = 'wait'; return; }
    step.state = 'done';
    const next = d.progress.find((x) => x.state === 'todo');
    if (next) { next.state = 'run'; later(s, 700, 'wzTick', p); return; }
    completeWorker(s, p.who, d);
  },
  wzRetry(s, p) {
    const d = wizard(s, p.who);
    const step = d.progress.find((x) => x.state === 'fail');
    if (!step) return;
    step.state = 'run';
    d.error = '';
    later(s, 700, 'wzTick', { who: p.who, token: d.token });
  },
  wzSignin(s, p) {
    const d = wizard(s, p.who);
    d.auth[p.pid] = 'waiting';
    d.error = '';
    later(s, 1300, 'wzSigned', { who: p.who, pid: p.pid, token: d.token });
  },
  wzSigned(s, p) {
    const d = wizard(s, p.who);
    if (!d || d.token !== p.token || d.auth[p.pid] !== 'waiting') return;
    d.auth[p.pid] = 'ready';
    finishAuthIfSettled(s, p.who, d);
  },
  wzSkip(s, p) { const d = wizard(s, p.who); d.auth[p.pid] = 'cancelled'; finishAuthIfSettled(s, p.who, d); },
  wzCancel(s, p) {
    const me = s.people[p.who];
    const d = wizard(s, p.who);
    me.dialog = null;
    const w = d && d.wid ? s.workers.find((x) => x.id === d.wid) : null;
    if (w && w.status === 'setup') { w.setup = clone(d); w.status = 'incomplete'; toast(s, p.who, w.name + ' is registered but not finished. Resume it from Workers.'); return; }
    toast(s, p.who, 'Setup cancelled. No worker was registered.');
  },
  workerResumeSetup(s, p) {
    const w = s.workers.find((x) => x.id === p.wid);
    if (!w?.setup || w.owner !== p.who) return;
    const d = s.people[p.who].dialog = w.setup;
    w.status = 'setup';
    d.token = ++s.seq;
    for (const id of Object.keys(d.auth)) if (d.auth[id] === 'waiting') d.auth[id] = 'todo';
    if (d.progress.some(step => step.state === 'run')) later(s, 700, 'wzTick', { who: p.who, token: d.token });
    logCloud(s, w.name + ' setup resumed · same registration');
  },
  workerSignin(s, p) {
    const w = s.workers.find((x) => x.id === p.wid);
    const prov = w.providers.find((x) => x.id === p.pid);
    prov.state = 'waiting';
    later(s, 1300, 'workerSigned', p);
  },
  workerSigned(s, p) {
    const w = s.workers.find((x) => x.id === p.wid);
    const prov = w && w.providers.find((x) => x.id === p.pid);
    if (!prov || prov.state !== 'waiting') return;
    prov.state = 'ready';
    toast(s, p.who, prov.label + ' is ready on ' + w.name + '. Other providers were not interrupted.');
  },
  workerOnline(s, p) {
    const w = s.workers.find((x) => x.id === p.wid);
    if (!w || w.online === p.on) return;
    w.online = p.on;
    logCloud(s, w.name + (p.on ? ' is back online' : ' went offline · its sessions are unavailable'));
    if (p.on) {
      for (const item of w.heldReplies || []) later(s, 0, item.type, item.payload);
      w.heldReplies = [];
      resumeRuns(s);
    }
  },
});

function completeWorker(s, who, d) {
  const w = s.workers.find((x) => x.id === d.wid);
  w.status = 'ready';
  w.providers.forEach((x) => { x.state = d.auth[x.id] === 'ready' ? 'ready' : 'signin'; });
  delete w.setup;
  d.step = 'done';
  logCloud(s, w.name + ' is ready on ' + w.server);
  const peer = other(who);
  if (w.kind === 'project' && isMember(s, peer, s.projects[w.pid]) && s.people[peer].online) toast(s, peer, nameOf(who) + ' added the project worker ' + w.name);
}
