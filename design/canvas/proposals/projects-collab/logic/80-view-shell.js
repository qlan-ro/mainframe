const ROUTE_TITLES = { mywork: 'My Work', local: 'Pressbook', project: 'Home', tasks: 'Tasks', artifacts: 'Artifacts', artifact: 'Artifact', session: 'Session', new: 'New session', settings: 'Project settings', account: 'Account and workers' };
const PROJECT_ROUTES = ['project', 'tasks', 'artifacts', 'settings'];
const cls = (on, name) => (on ? name || 'is-active' : '');

function msgView(m, b, readOnly, agent) {
  const acts = readOnly ? [] : m.acts;
  return {
    id: m.id, me: m.who === 'me', agent: m.who === 'agent', note: m.who === 'note', quoted: m.who === 'quoted',
    name: m.who === 'agent' ? m.name || agent : m.name || '', text: m.text, time: hhmm(m.t),
    tools: m.tools || [], showTools: !!m.summary, summary: m.summary, hasNote: !!m.note, noteText: m.note || '', hasActs: acts.length > 0,
    acts: acts.map((a) => ({ label: a.label, cls: a.kind === 'primary' ? 'btn btn-primary' : 'btn', run: a.type === 'nav' ? b.on('nav', a.arg) : b.on(a.type, Object.assign({ mid: m.id }, a.arg)) })),
  };
}

function sideProjects(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  const fn = { badge: acc.proj && acc.proj.cloud ? 'Cloud' : 'Local', on: b.on('nav', { route: 'project' }) };
  const list = me.localProjects.map((p) => ({ letter: p.letter, name: p.name, on: b.on('nav', { route: 'local' }) }));
  const sub = {};
  ['project', 'tasks', 'artifacts', 'settings'].forEach((r) => {
    sub[r] = { cls: cls(me.route === r || (r === 'artifacts' && me.route === 'artifact')), on: b.on('nav', { route: r }) };
  });
  const active = acc.proj ? { name: 'Fieldnotes', letter: 'F', subtitle: 'Project Home · ' + fn.badge, on: fn.on }
    : { ...list[0], subtitle: 'Local project' };
  return { list, fn, active, both: !!acc.proj && list.length > 0, inFieldnotes: !!acc.proj, sub };
}

function headerView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  const inProj = PROJECT_ROUTES.includes(me.route) || me.route === 'artifact';
  const proj = acc.proj;
  const members = proj ? proj.members.map((m) => ({ initial: nameOf(m)[0], title: nameOf(m) + (m === proj.owner ? ' · owner' : '') })) : [];
  return {
    title: inProj && !proj ? 'Fieldnotes' : ROUTE_TITLES[me.route] || '',
    crumb: inProj ? 'Fieldnotes' : '',
    hasCrumb: inProj && !!proj,
    inProject: inProj && !!proj, showMembers: inProj && !!proj && proj.cloud,
    members,
    showInvite: inProj && !!proj && who === s.proj.owner,
    invite: b.on('inviteOpen'),
    badge: proj && (proj.cloud) ? 'Cloud project' : 'Local project',
    showBadge: inProj && !!proj,
  };
}

function footerView(s, who, b) {
  const me = s.people[who];
  return {
    label: me.account === 'in' ? PEOPLE[who].email : 'Not signed in',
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
  return { show: true, text: 'Offline. Showing Fieldnotes' + when + '. Drafts stay on this Mac. Publishing, comments and agents wait for a connection.' };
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
  const removed = me.notice === 'removed' || (s.proj.invites.some((i) => i.who === who && i.status === 'accepted') && !isMember(s, who));
  return {
    title: removed ? 'You no longer have access to Fieldnotes' : 'Fieldnotes isn’t available',
    text: removed ? 'Shared tasks, artifacts and sessions are hidden. Your private drafts and forks stay on this Mac.' : 'Accept an invitation to see this project.',
    home: b.on('nav', { route: 'mywork' }),
  };
}

function viewFor(s, who, b) {
  const me = s.people[who];
  return {
    side: who, person: nameOf(who), mac: PEOPLE[who].mac, initial: nameOf(who)[0],
    navMyWork: { cls: cls(me.route === 'mywork'), on: b.on('nav', { route: 'mywork' }) },
    navNew: { cls: cls(me.route === 'new'), on: b.on('nav', { route: 'new' }) },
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
