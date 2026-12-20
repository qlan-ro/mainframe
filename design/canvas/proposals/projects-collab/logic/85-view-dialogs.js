const STEP_STATE = { todo: 'Waiting', run: 'Working…', done: 'Done', fail: 'Failed', wait: 'Your turn' };
const AUTH_STATE = { todo: 'Not signed in', waiting: 'Waiting for the browser…', ready: 'Signed in', cancelled: 'Skipped · sign in later' };

function dlgShare(s, who, d, b) {
  const loc = findSession(s, d.sid);
  const peer = other(who);
  return {
    preview: loc?.sess.messages.map(m => m.text).join('\n\n'), title: loc ? loc.sess.title : '', where: loc && loc.worker ? loc.worker.name : 'This Mac',
    project: { sel: d.scope === 'project', on: b.on('shareScope', { value: 'project' }) },
    person: { sel: d.scope === peer, on: b.on('shareScope', { value: peer }), label: nameOf(peer) + ' only' },
    ack: d.ack, toggleAck: b.on('shareAck'), cancel: b.on('closeDialog'), confirm: b.on('shareConfirm'),
    error: d.error || '', hasError: !!d.error, cant: !d.ack,
    count: loc ? plural(loc.sess.messages.length, 'message', 'messages') : '',
  };
}

function wzServers(s, who, d, b) {
  const mine = s.servers.filter((x) => x.owner === who);
  const rows = mine.map((x) => ({
    label: x.host, hint: x.os + ' · ' + plural(s.workers.filter((w) => w.server === x.host).length, 'worker', 'workers') + ' already',
    sel: d.server === x.id, on: b.on('wzSet', { field: 'server', value: x.id }),
  }));
  rows.push({ label: 'Connect a new server', hint: 'Mainframe installs everything it needs', sel: d.server === 'new', on: b.on('wzSet', { field: 'server', value: 'new' }) });
  return rows;
}

function wzProgress(d) {
  return d.progress.map((p) => ({ label: p.label, state: STEP_STATE[p.state], cls: 'step step-' + p.state, isAuth: p.id === 'auth' && p.state === 'wait' }));
}

function wzAuth(d, b) {
  const authOpen = !!d.progress.find((p) => p.id === 'auth' && p.state === 'wait');
  return Object.keys(d.providers).filter((k) => d.providers[k]).map((k) => ({
    label: PROVIDERS[k], state: AUTH_STATE[d.auth[k]] || '', code: 'Code ' + (k === 'claude' ? 'FN-4821' : 'FN-7730') + ' · simulated',
    canSignin: authOpen && (d.auth[k] === 'todo' || d.auth[k] === 'cancelled'), waiting: d.auth[k] === 'waiting',
    canSkip: authOpen && d.auth[k] === 'todo', done: d.auth[k] === 'ready',
    signin: b.on('wzSignin', { pid: k }), skip: b.on('wzSkip', { pid: k }),
  }));
}

function dlgWorker(s, who, d, b) {
  const project = canAddProjectWorker(s, who);
  const w = d.wid ? s.workers.find((x) => x.id === d.wid) : null;
  return {
    access: d.step === 'access', server: d.step === 'server', providers: d.step === 'providers', setup: d.step === 'setup', done: d.step === 'done',
    stepText: { access: 'Who can use it', server: d.access === 'personal' ? 'Personal worker · Choose a server' : 'Project worker · Choose a server', providers: 'Choose AI providers', setup: 'Setting up', done: 'Ready' }[d.step],
    personal: { sel: d.access === 'personal', on: b.on('wzSet', { field: 'access', value: 'personal' }), disabled: false },
    project: { sel: d.access === 'project', on: b.on('wzSet', { field: 'access', value: 'project' }), disabled: !project },
    projectHint: project ? 'Project members can start sessions and jobs on it' : 'Available to owners of Cloud projects',
    servers: wzServers(s, who, d, b), isNew: d.server === 'new',
    host: d.host, hostInput: b.val('wzSet', { field: 'host' }), name: d.name, nameInput: b.val('wzSet', { field: 'name' }),
    authOk: d.authOk, toggleAuth: b.on('wzToggle', { field: 'authOk' }),
    claude: d.providers.claude, codex: d.providers.codex, toggleClaude: b.on('wzToggle', { field: 'claude' }), toggleCodex: b.on('wzToggle', { field: 'codex' }),
    progress: wzProgress(d), auth: wzAuth(d, b), authOpen: !!d.progress.find((p) => p.id === 'auth' && p.state === 'wait'),
    failed: !!d.progress.find((p) => p.state === 'fail'), retry: b.on('wzRetry'),
    error: d.error || '', hasError: !!d.error,
    next: b.on('wzNext'), back: b.on('wzBack'), cancel: b.on('wzCancel'), finish: b.on('closeDialog'),
    canBack: (project && d.step === 'server') || d.step === 'providers', notDone: d.step !== 'done', showNext: ['access', 'server', 'providers'].includes(d.step),
    nextLabel: d.step === 'providers' ? 'Set up worker' : 'Continue',
    doneTitle: w ? w.name + ' is ready' : '',
    doneText: w ? (w.kind === 'project' ? 'Project members can now choose it in New session.' : 'Only you can choose it, in any project.') + ' ' + w.providers.map((p) => p.label + ': ' + (PSTATE[p.state] || p.state)).join(' · ') : '',
    tryIt: b.on('wzTry', {}),
  };
}

ACTIONS.wzTry = (s, p) => {
  const me = s.people[p.who];
  const d = me.dialog;
  newChat(s, p.who, me.pid);
  me.fresh.worker = d && d.wid ? d.wid : 'mac';
  me.dialog = null;
  me.route = 'new';
};
