const PSTATE = { ready: 'Ready', signin: 'Needs sign-in', waiting: 'Signing in…', pending: 'Not checked' };

function workerRow(s, who, w, b) {
  const status = !w.online ? 'Offline' : w.status === 'ready' ? 'Ready' : w.status === 'incomplete' ? 'Setup not finished' : 'Setting up';
  return {
    actions: b.ops(workerControls(s, who, w)), name: w.name, server: w.server, status, kind: w.kind === 'project' ? 'Project worker' : 'Personal worker · only ' + nameOf(w.owner),
    statusCls: status === 'Ready' ? 'chip chip-ok' : status === 'Offline' ? 'chip chip-off' : 'chip chip-warn',
    providers: w.providers.map((p) => ({
      label: p.label, state: PSTATE[p.state] || p.state, needs: p.state === 'signin' && w.owner === who && w.online,
      cls: p.state === 'ready' ? 'prov prov-ok' : 'prov prov-warn', signin: b.on('workerSignin', { wid: w.id, pid: p.id }),
    })),
    incomplete: w.status === 'incomplete' && w.owner === who, resume: b.on('workerResumeSetup', { wid: w.id }),
    sessions: plural(w.sessions.filter((x) => x.owner === who).length + botThreadCount(s, who, w.id), 'session', 'sessions') + ' of yours',
  };
}

function settingsView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  if (!acc.proj) return { ok: false };
  const pj = hubOf(s, acc.proj.id);

  const owner = who === pj.owner;
  const tab = (k) => ({ cls: cls(me.setTab === k), on: b.on('nav', { route: 'settings', setTab: k }), sel: me.setTab === k ? 'true' : 'false' });
  const invites = owner ? pj.invites.filter((i) => i.status === 'pending') : [];
  const restore = workerAccessHint(s, who, pj);
  const workers = s.workers.filter(w => w.kind === 'project' && w.pid === pj.id && (owner || canUse(s, who, w)) && !w.retired);
  return {
    ok: true, tabs: { members: tab('members'), workers: tab('workers'), bots: tab('bots') },
    t: { members: me.setTab === 'members', workers: me.setTab === 'workers', bots: me.setTab === 'bots' },
    membership: b.ops(membershipOptions(s, who, pj)),
    members: acc.proj.members.map((m) => ({
      name: nameOf(m), initial: nameOf(m)[0], email: PEOPLE[m].email, role: m === pj.owner ? 'Owner' : 'Member', you: m === who ? ' (you)' : '',
      canRemove: owner && m !== who, remove: b.on('removeOpen', { target: m }),
    })),
    invites: invites.map((i) => ({ email: i.email, since: 'Sent at ' + hhmm(i.t), revoke: b.on('inviteRevoke', { id: i.id }) })),
    hasInvites: invites.length > 0, canInvite: owner, invite: b.on('inviteOpen'),
    ownerNote: nameOf(pj.owner) + ' owns ' + pj.name + ' and manages its members.', hasOwnerNote: !owner,
    localNote: pj.name + ' is a local project. Inviting someone moves it to Mainframe Cloud. You review what is shared first.',
    isLocal: !pj.cloud,
    workers: workers.map((w) => workerRow(s, who, w, b)), hasWorkers: workers.length > 0, noWorkers: !restore && workers.length === 0,
    addWorker: b.on('workerOpen', { kind: 'project' }), cantAddWorker: !canAddProjectWorker(s, who),
    workerNote: !pj.cloud ? 'Move ' + pj.name + ' to Mainframe Cloud by inviting someone before adding a project worker.'
      : restore || 'Each member gets a private workspace on the project worker.',
    coordinatorHome: homeSetting(s, who, b, 'coord', pj.id),
    privateBots: visibleBots(s, who, pj.id).filter(v => !v.shared).map(v => ({
      label: v.name, home: homeSetting(s, who, b, 'specialist', null, v),
    })),
    extras: b.ops(botOptions(s, who, pj)), folders: b.on('folders'), memory: b.on('projectMemory'), instructions: b.on('projectInstructions', { pid: pj.id }),
    hasTemplates: Object.keys(pj.templates || {}).length > 0,
    templates: b.ops(Object.values(pj.templates || {}).map(t => button('Create ' + t.name, () => makeBot(s, who, pj.id, t)))),
    modes: [['ask','Ask first'],['manual','Manual'], ...(s.later ? [['auto','Automatic (after first release)']] : [])]
      .map(([value, name]) => ({ name, active: me.delegation === value, choose: b.on('setDelegation', { value }) })),
    botName: pj.bot.name,
    botText: pj.cloud ? 'Shared definition. Each member talks to ' + pj.bot.name + ' privately with their own provider and memory.' : 'Only you talk to ' + pj.bot.name + ' while ' + pj.name + ' is local. Members you invite get their own private conversation.',

  };
}

function accountView(s, who, b) {
  const me = s.people[who];
  const workers = s.workers.filter((w) => w.kind === 'personal' && w.owner === who && !w.retired);
  return {
    defaultHome: homeSetting(s, who, b, 'default'), assistantHome: homeSetting(s, who, b, 'assistant'),
    signout: b.on('signout'), signedIn: me.account === 'in', signedOut: me.account !== 'in', email: PEOPLE[who].email, signIn: b.on('signinOpen'),
    workers: workers.map((w) => workerRow(s, who, w, b)), hasWorkers: workers.length > 0, noWorkers: workers.length === 0,
    addWorker: b.on('workerOpen', { kind: 'personal' }), hasServers: s.servers.some((x) => x.owner === who),
    servers: s.servers.filter((x) => x.owner === who).map((x) => ({ host: x.host, os: x.os, count: plural(s.workers.filter((w) => w.server === x.host).length, 'worker', 'workers') })),
    mac: PEOPLE[who].mac,
  };
}

function dlgSignin(d, b) {
  return {
    email: d.email, emailInput: b.val('signinEmail'), start: b.on('signinStart'), cancel: b.on('signinCancel'),
    form: d.step === 'form', waiting: d.step === 'waiting', error: d.error || '', hasError: !!d.error,
    reason: d.then === 'invite' ? 'Inviting someone needs a Mainframe Cloud account. Your local projects keep working either way.' : 'Sign in to collaborate on shared projects. You can use personal workers without a Cloud account.',
  };
}

function dlgInvite(s, who, d, b) {
  const me = s.people[who];
  const pj = hubOf(s, d.pid);
  const bots = pj.bot.name + ' coordinator and ' + Object.keys(pj.templates || {}).length + ' shared templates';
  return {
    name: pj.name, email: d.email, emailInput: b.val('inviteEmail'), form: d.step === 'form', review: d.step === 'review',
    upgrade: !pj.cloud, next: b.on('inviteStep', { step: 'review' }), back: b.on('inviteStep', { step: 'form' }),
    cancel: b.on('inviteCancel'), confirm: b.on('inviteConfirm'), error: d.error || '', hasError: !!d.error,
    cantNext: !/.+@.+\..+/.test(d.email.trim()),
    confirmLabel: pj.cloud ? 'Send invitation' : 'Move to Cloud and invite',
    shared: [
      plural(pj.tasks.length, 'shared task', 'shared tasks') + ' with comments',
      plural(pj.artifacts.length, 'published artifact', 'published artifacts') + ' and their versions',
      'Project knowledge and settings',
      bots,
    ],
    private: [
      plural(privFor(me).length, 'private artifact draft', 'private artifact drafts'),
      'My Work: ' + plural(me.todos.length, 'personal item', 'personal items'),
      'Your ' + pj.bot.name + ' conversation and every session · each stays on its worker',
      'Provider accounts, credentials and memory',
    ],
  };
}

function dlgPublish({ pj, shared, draft }, d, b) {
  const { body } = d;
  const review = { review: d };
  const base = shared ? latest(shared).body : '';
  const counts = diffCount(base, body);
  return {
    title: (shared || draft).title, first: !shared, later: !!shared, folder: d.folder, setFolder: b.val('publishFolder', review),
    label: hasConflict(shared, draft) ? 'Overwrite v' + d.expected : 'Publish',
    folders: (pj.folders || FOLDERS).map((f) => ({ value: f, label: 'Shared › ' + f })),
    version: shared ? 'v' + (latest(shared).n + 1) + ' · replaces v' + latest(shared).n + ' for readers. v' + latest(shared).n + ' stays in history.' : 'v1 · first published version',
    changes: shared ? '+' + counts.add + ' −' + counts.del + ' lines compared with v' + latest(shared).n : plural(body.split('\n').filter((l) => l.trim()).length, 'line', 'lines') + (draft.kind === 'html' ? ' · 3 files' : ''),
    diff: shared ? diffView(base, body).filter((l) => l.sign !== ' ') : [], hasDiff: !!shared,
    note: d.note, noteInput: b.val('publishNote', review), cancel: b.on('closeDialog'), confirm: b.on('publishConfirm', review),
    audience: pj.cloud ? 'Every member of ' + pj.name + ' sees it right away at the same link.' : pj.name + ' is local, so only you can see it until you invite someone.',
  };
}

function dialogView(s, who, b) {
  const d = s.people[who].dialog;
  const kind = d ? d.kind : '';
  const out = { open: !!d, signin: kind === 'signin', invite: kind === 'invite', remove: kind === 'remove', publish: kind === 'publish', share: kind === 'share', worker: kind === 'worker', close: b.on('closeDialog') };
  if (kind === 'signin') out.si = dlgSignin(d, b);
  if (kind === 'invite') out.inv = dlgInvite(s, who, d, b);
  if (kind === 'publish') {
    const target = reviewTarget(s, who, d);
    if (target.error) return { open: false };
    out.pub = dlgPublish(target, d, b);
  }
  if (kind === 'share') out.sh = dlgShare(s, who, d, b);
  if (kind === 'worker') out.wz = dlgWorker(s, who, d, b);
  if (kind === 'remove') out.rm = { name: nameOf(d.target), project: hubOf(s, d.pid).name, confirm: b.on('removeConfirm'), cancel: b.on('closeDialog') };
  return out;
}
