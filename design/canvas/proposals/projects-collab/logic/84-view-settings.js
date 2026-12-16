const PSTATE = { ready: 'Ready', signin: 'Needs sign-in', waiting: 'Signing in…', pending: 'Not checked' };

function workerRow(who, w, b) {
  const status = !w.online ? 'Offline' : w.status === 'ready' ? 'Ready' : w.status === 'incomplete' ? 'Setup not finished' : 'Setting up';
  return {
    name: w.name, server: w.server, status, kind: w.kind === 'project' ? 'Project worker · members of Fieldnotes' : 'Personal worker · only ' + nameOf(w.owner),
    statusCls: status === 'Ready' ? 'chip chip-ok' : status === 'Offline' ? 'chip chip-off' : 'chip chip-warn',
    providers: w.providers.map((p) => ({
      label: p.label, state: PSTATE[p.state] || p.state, needs: p.state === 'signin' && w.owner === who && w.online,
      cls: p.state === 'ready' ? 'prov prov-ok' : 'prov prov-warn', signin: b.on('workerSignin', { wid: w.id, pid: p.id }),
    })),
    incomplete: w.status === 'incomplete' && w.owner === who, resume: b.on('workerResumeSetup', { wid: w.id }),
    sessions: plural(w.sessions.filter((x) => x.owner === who).length, 'session', 'sessions') + ' of yours',
  };
}

function settingsView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  if (!acc.proj) return { ok: false };
  const pj = hubOf(s, acc.proj.id);
  const fn = pj.id === FN;
  const owner = who === pj.owner;
  const tab = (k) => ({ cls: cls(me.setTab === k), on: b.on('nav', { route: 'settings', setTab: k }), sel: me.setTab === k ? 'true' : 'false' });
  const invites = owner ? pj.invites.filter((i) => i.status === 'pending') : [];
  const workers = fn ? s.workers.filter((w) => w.kind === 'project' && acc.member) : [];
  return {
    ok: true, tabs: { members: tab('members'), workers: tab('workers'), bots: tab('bots') },
    t: { members: me.setTab === 'members', workers: me.setTab === 'workers', bots: me.setTab === 'bots' },
    members: acc.proj.members.map((m) => ({
      name: nameOf(m), initial: nameOf(m)[0], email: PEOPLE[m].email, role: m === pj.owner ? 'Owner' : 'Member', you: m === who ? ' (you)' : '',
      canRemove: owner && m !== who, remove: b.on('removeOpen', { target: m }),
    })),
    invites: invites.map((i) => ({ email: i.email, since: 'Sent at ' + hhmm(i.t), revoke: b.on('inviteRevoke', { id: i.id }) })),
    hasInvites: invites.length > 0, canInvite: owner, invite: b.on('inviteOpen'),
    ownerNote: nameOf(pj.owner) + ' owns ' + pj.name + ' and manages its members.', hasOwnerNote: !owner,
    localNote: pj.name + ' is a local project. Inviting someone moves it to Mainframe Cloud. You review what is shared first.',
    isLocal: !pj.cloud,
    workers: workers.map((w) => workerRow(who, w, b)), hasWorkers: workers.length > 0, noWorkers: workers.length === 0,
    addWorker: b.on('workerOpen', { kind: 'project' }), cantAddWorker: !fn || !(pj.cloud && acc.live),
    workerNote: !pj.cloud ? 'Move ' + pj.name + ' to Mainframe Cloud by inviting someone before adding a project worker.'
      : fn ? 'Project workers run sessions and jobs for members. Each worker keeps the history of the sessions it runs.' : pj.name + ' has no project workers. Members run its sessions on their own Macs or personal workers.',
    delegation: me.delegation, setDelegation: b.val('setDelegation'),
    botName: pj.bot.name,
    botText: (pj.cloud ? 'Shared definition. Each member talks to ' + pj.bot.name + ' privately with their own provider and memory.' : 'Only you talk to ' + pj.bot.name + ' while ' + pj.name + ' is local. Members you invite get their own private conversation.') + ' Instructions: ' + pj.bot.instructions,
    hasSpecialist: fn,
  };
}

function accountView(s, who, b) {
  const me = s.people[who];
  const workers = s.workers.filter((w) => w.kind === 'personal' && w.owner === who);
  return {
    signedIn: me.account === 'in', signedOut: me.account !== 'in', email: PEOPLE[who].email, signIn: b.on('signinOpen'),
    workers: workers.map((w) => workerRow(who, w, b)), hasWorkers: workers.length > 0, noWorkers: workers.length === 0,
    addWorker: b.on('workerOpen', { kind: 'personal' }), hasServers: s.servers.some((x) => x.owner === who),
    servers: s.servers.filter((x) => x.owner === who).map((x) => ({ host: x.host, os: x.os, count: plural(s.workers.filter((w) => w.server === x.host).length, 'worker', 'workers') })),
    mac: PEOPLE[who].mac,
  };
}

function dlgSignin(d, b) {
  return {
    email: d.email, emailInput: b.val('signinEmail'), start: b.on('signinStart'), cancel: b.on('signinCancel'),
    form: d.step === 'form', waiting: d.step === 'waiting', error: d.error || '', hasError: !!d.error,
    reason: d.then === 'invite' ? 'Inviting someone needs a Mainframe Cloud account. Your local projects keep working either way.' : d.then === 'worker' ? 'Remote workers need a Mainframe Cloud account. This Mac keeps working without one.' : 'Sign in for shared projects and remote workers. Local projects keep working without an account.',
  };
}

function dlgInvite(s, who, d, b) {
  const me = s.people[who];
  const pj = hubOf(s, d.pid);
  const bots = pj.id === FN ? pj.bot.name + ' and Iris, the project coordinator and specialist definitions' : pj.bot.name + ', the project coordinator definition';
  return {
    name: pj.name, email: d.email, emailInput: b.val('inviteEmail'), form: d.step === 'form', review: d.step === 'review',
    upgrade: !pj.cloud, next: b.on('inviteStep', { step: 'review' }), back: b.on('inviteStep', { step: 'form' }),
    cancel: b.on('inviteCancel'), confirm: b.on('inviteConfirm'), error: d.error || '', hasError: !!d.error,
    cantNext: !/.+@.+\..+/.test(d.email.trim()),
    confirmLabel: pj.cloud ? 'Send invitation' : 'Move to Cloud and invite',
    shared: [
      plural(pj.tasks.length, 'shared task', 'shared tasks') + ' with comments',
      plural(pj.artifacts.length, 'published artifact', 'published artifacts') + ' and their versions',
      plural(pj.decisions.length, 'decision', 'decisions') + ' and project settings',
      bots,
    ],
    private: [
      plural(me.priv.length, 'private artifact draft', 'private artifact drafts'),
      'My Work: ' + plural(me.todos.length, 'personal item', 'personal items'),
      'Your ' + pj.bot.name + ' conversation and every session · they stay on This Mac',
      'Provider accounts, credentials and memory',
    ],
  };
}

function dlgPublish(s, who, d, b) {
  const me = s.people[who];
  const priv = me.priv.find((a) => a.id === d.id);
  const shared = sharedById(s, d.id);
  const pj = shared ? projOfArt(s, d.id) : hubOf(s, me.pid);
  const body = priv ? priv.body : me.drafts[d.id].body;
  const base = shared ? latest(shared).body : '';
  const counts = diffCount(base, body);
  return {
    title: priv ? priv.title : shared.title, first: !shared, later: !!shared, folder: d.folder, setFolder: b.val('publishFolder'),
    folders: FOLDERS.map((f) => ({ value: f, label: 'Shared › ' + f })),
    version: shared ? 'v' + (latest(shared).n + 1) + ' · replaces v' + latest(shared).n + ' for readers. v' + latest(shared).n + ' stays in history.' : 'v1 · first published version',
    changes: shared ? '+' + counts.add + ' −' + counts.del + ' lines compared with v' + latest(shared).n : plural(body.split('\n').filter((l) => l.trim()).length, 'line', 'lines') + (priv.kind === 'html' ? ' · 3 files' : ''),
    diff: shared ? diffView(base, body).filter((l) => l.sign !== ' ').slice(0, 6) : [], hasDiff: !!shared,
    note: d.note, noteInput: b.val('publishNote'), cancel: b.on('closeDialog'), confirm: b.on('publishConfirm'),
    error: d.error || '', hasError: !!d.error,
    audience: pj.cloud ? 'Every member of ' + pj.name + ' sees it right away at the same link.' : pj.name + ' is local, so only you can see it until you invite someone.',
  };
}

function dialogView(s, who, b) {
  const d = s.people[who].dialog;
  const kind = d ? d.kind : '';
  const out = { open: !!d, signin: kind === 'signin', invite: kind === 'invite', remove: kind === 'remove', publish: kind === 'publish', share: kind === 'share', worker: kind === 'worker', close: b.on('closeDialog') };
  if (kind === 'signin') out.si = dlgSignin(d, b);
  if (kind === 'invite') out.inv = dlgInvite(s, who, d, b);
  if (kind === 'publish') out.pub = dlgPublish(s, who, d, b);
  if (kind === 'share') out.sh = dlgShare(s, who, d, b);
  if (kind === 'worker') out.wz = dlgWorker(s, who, d, b);
  if (kind === 'remove') out.rm = { name: nameOf(d.target), project: hubOf(s, d.pid).name, confirm: b.on('removeConfirm'), cancel: b.on('closeDialog') };
  return out;
}
