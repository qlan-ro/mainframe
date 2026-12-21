const ROUTE_TITLES = { mywork: 'My Work', project: 'Home', tasks: 'Tasks', artifacts: 'Artifacts', artifact: 'Artifact', session: 'Session', new: 'New session', settings: 'Project settings', account: 'Account and workers' };
const PROJECT_ROUTES = ['project', 'tasks', 'artifacts', 'settings'];
const cls = (on, name) => (on ? name || 'is-active' : '');

function msgView(m, b, readOnly, agent) {
  const acts = readOnly ? [] : m.acts;
  const canFork = !readOnly && !!m.canFork;
  return {
    mention: m.mention, plain: !m.mention,
    whoCls: m.name ? 'msg-who credited' : 'msg-who', id: m.id, me: m.who === 'me', agent: m.who === 'agent', note: m.who === 'note', quoted: m.who === 'quoted',
    name: m.who === 'agent' ? m.name || agent : m.name || '', text: m.text, time: hhmm(m.t),
    tools: m.tools || [], showTools: !!m.summary, summary: m.summary, hasNote: !!m.note, noteText: m.note || '', hasActs: canFork || acts.length > 0,
    forks: readOnly ? [] : (m.forks || []).map(({ sid, title }) => ({
      title, href: '#session-' + sid, open: e => { e.preventDefault(); b.on('nav', { route: 'session', sid })(); },
    })),
    canFork, fork: canFork ? b.on('branch', { mid: m.id }) : null,
    acts: acts.map((a) => ({ label: a.label, cls: a.kind === 'primary' ? 'btn btn-primary' : 'btn', run: a.type === 'nav' ? b.on('nav', a.arg) : b.on(a.type, Object.assign({ mid: m.id }, a.arg)) })),
  };
}

function sideProjects(s, who, b) {
  const me = s.people[who], sub = {};
  for (const route of ['project', 'tasks', 'artifacts', 'settings']) {
    sub[route] = { cls: cls(me.route === route || (route === 'artifacts' && me.route === 'artifact')), on: b.on('nav', { route }) };
  }
  return { sub };
}

function headerView(s, who, b) {
  const me = s.people[who];
  const draftBot = me.route === 'new' && me.fresh.botId ? visibleBots(s, who, me.pid).find(v => v.id === me.fresh.botId) : null;
  const acc = access(s, who);
  const inProj = PROJECT_ROUTES.includes(me.route) || me.route === 'artifact';
  const proj = acc.proj;
  const name = hubOf(s, me.pid).name;
  const members = proj ? proj.members.map((m) => ({ initial: nameOf(m)[0], title: nameOf(m) + (m === proj.owner ? ' · owner' : '') })) : [];
  return {
    title: inProj && !proj ? name : draftBot?.name || ROUTE_TITLES[me.route] || '',
    crumb: inProj ? name : '',
    hasCrumb: inProj && !!proj,
    inProject: inProj && !!proj, showMembers: inProj && !!proj && proj.cloud,
    members,
    showInvite: inProj && !!proj && who === proj.owner,
    invite: b.on('inviteOpen'),
    badge: proj && (proj.cloud) ? 'Cloud project' : 'Local project',
    showBadge: inProj && !!proj,
  };
}

function footerView(s, who, b) {
  const me = s.people[who];
  return {
    label: 'Account and workers · ' + (me.account === 'in' ? nameOf(who) + ' · ' + PEOPLE[who].email : 'Signed out'),
    on: b.on('nav', { route: 'account' }),
    cls: cls(me.route === 'account'),
    netCls: me.online ? 'net-on' : 'net-off',
  };
}

function offlineView(s, who) {
  const me = s.people[who];
  if (me.online) return { show: false, text: '' };
  const acc = access(s, who);
  const when = acc.proj && acc.proj.cachedAt ? ' as of ' + hhmm(acc.proj.cachedAt) : '';
  const name = acc.proj ? acc.proj.name : 'cached projects';
  return { show: true, text: 'Offline. Showing ' + name + when + '. Remote drafts need a connection. Publishing, comments and agents wait for a connection.' };
}

function routeFlags(s, who) {
  const me = s.people[who];
  const acc = access(s, who);
  const needsProj = PROJECT_ROUTES.includes(me.route);
  const blocked = needsProj && !acc.proj;
  const r = { noProject: blocked };
  ['mywork', 'project', 'tasks', 'artifacts', 'artifact', 'session', 'new', 'settings', 'account'].forEach((k) => { r[k] = !blocked && me.route === k; });
  r.newRoute = r.new;
  return r;
}

function noProjectView(s, who, b) {
  const me = s.people[who];
  const pj = hubOf(s, me.pid);
  const removed = me.removedFrom.includes(pj.id) || (pj.invites.some((i) => i.who === who && i.status === 'accepted') && !isMember(s, who, pj));
  if (!removed && pj.cloud && pj.members.includes(who)) return cloudGate(s, who, pj, b);
  return {
    title: removed ? 'You no longer have access to ' + pj.name : pj.name + ' isn’t available',
    text: removed ? 'Shared tasks, artifacts and sessions are hidden. Drafts from shared versions are locked. Your private forks stay yours.' : 'Accept an invitation to see this project.',
    home: b.on('nav', { route: 'mywork' }), canSignIn: false,
  };
}

function cloudGate(s, who, pj, b) {
  const me = s.people[who];
  const out = !me.online ? 'You are offline. ' + pj.name + ' opens when you reconnect.' : pj.name + ' is a Cloud project. Sign in to see its tasks, artifacts and ' + pj.bot.name + '.';
  return {
    title: me.account === 'in' ? pj.name + ' isn’t available offline' : 'Sign in to open ' + pj.name,
    text: out + ' Your ' + pj.name + ' sessions on this Mac are still in the sidebar.',
    home: b.on('nav', { route: 'mywork' }), canSignIn: me.online && me.account !== 'in', signIn: b.on('signinOpen'),
  };
}

function viewFor(s, who, b) {
  const me = s.people[who];
  return {
    activate: e => {
      const root = e.currentTarget;
      if ((me.menu || me.dialog || me.panel) && !root.contains(root.ownerDocument.activeElement)) root.focus({ preventScroll: true });
    },
    escape: e => {
      if (e.key !== 'Escape') return;
      if (me.menu) b.on('composerMenu', { kind: '' })();
      else if (me.panel) b.on('cancelForm')();
      else if (me.dialog) b.on(me.dialog.kind === 'worker' ? 'wzCancel' : 'closeDialog')();
      else if (me.info) b.on('desktopToggle', { field: 'info' })();
    },
    compose: composerOptions(s, who, b), phone: pocketView(s, who, b), panel: formView(me, b), tree: treeView(s, who, b), side: who, person: nameOf(who), mac: PEOPLE[who].mac, initial: nameOf(who)[0],
    navMyWork: { cls: cls(me.route === 'mywork'), on: b.on('nav', { route: 'mywork' }) },
    navNew: { cls: cls(me.route === 'new' && !me.fresh.botId), on: b.on('newChat') },
    projects: sideProjects(s, who, b),
    sessions: sessionRows(s, who, b), desktop: desktopView(s, who, b),
    foot: footerView(s, who, b),
    hdr: headerView(s, who, b),
    off: offlineView(s, who),
    r: routeFlags(s, who),
    none: noProjectView(s, who, b),
    toasts: me.toasts.map((t) => ({ id: t.id, text: t.text, close: b.on('toastDone', { id: t.id }) })),
    home: homeView(s, who, b),
    proj: projectView(s, who, b),
    tasks: tasksView(s, who, b),
    lib: libraryView(s, who, b),
    art: artifactView(s, who, b),
    sess: sessionView(s, who, b),
    fresh: freshView(s, who, b),
    set: settingsView(s, who, b),
    acct: accountView(s, who, b),
    dlg: dialogView(s, who, b),
  };
}
