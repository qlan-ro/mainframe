function recentLabel(age) {
  if (age < 2) return 'now';
  if (age < 60) return age + 'm';
  if (age < 1440) return Math.floor(age / 60) + 'h';
  return Math.floor(age / 1440) + 'd';
}

function listEntry(s, who, b, loc) {
  const me = s.people[who];
  const x = loc.sess;
  const up = hostReachable(s, who, loc);
  const dot = !up ? 'dot-off' : x.status === 'approval' ? 'dot-warn' : x.status === 'running' || x.busy ? 'dot-live' : '';
  const project = x.project || 'Fieldnotes';
  const date = x.t < -1440 ? 'Earlier' : x.t < 0 ? 'Yesterday' : 'Today';
  return {
    id: x.id, title: x.title, project, letter: project[0], dot, active: !!dot,
    section: x.owner !== who ? 'Shared with you' : x.pinned ? 'Pinned' : date,
    when: who !== x.owner ? nameOf(x.owner) : recentLabel(s.clock - x.t),
    cls: cls(me.route === 'session' && me.sid === x.id),
    on: b.on('nav', { route: 'session', sid: x.id }), close: b.on('closeTab', { sid: x.id }),
    closeLabel: 'Close ' + x.title,
  };
}

function sessionRows(s, who, b) {
  const me = s.people[who];
  const rows = allSessions(s).filter((loc) => sessionAccess(s, who, loc).allowed)
    .sort((a, z) => z.sess.t - a.sess.t).map((loc) => listEntry(s, who, b, loc));
  const visible = rows.filter((x) => x.title.toLowerCase().includes(me.query.trim().toLowerCase()));
  const sections = ['Pinned', 'Shared with you', 'Today', 'Yesterday', 'Earlier']
    .map((name) => ({ name, rows: visible.filter((x) => x.section === name) })).filter((g) => g.rows.length);
  const tabs = me.tabs.map((id) => rows.find((x) => x.id === id)).filter(Boolean);
  return { sections, tabs, none: !sections.length, query: me.query, filter: b.val('filterSessions') };
}

function desktopView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  const toggle = (field) => b.on('desktopToggle', { field });
  const session = me.route === 'session';
  const target = session || me.route === 'new';
  const local = me.localProjects.find((x) => x.id === me.pid) || me.localProjects[0] || { name: '' };
  return {
    session, other: !session, chatCls: cls(target), workspaceCls: cls(me.route === 'artifacts' || me.route === 'artifact'),
    chat: b.on('returnChat'), workspace: b.on('nav', { route: acc.proj ? 'artifacts' : 'local' }),
    local: me.route === 'local', localName: local.name,
    detail: me.info, info: toggle('info'), searching: me.searching, search: toggle('searching'),
    compactUsage: !!me.hideUsage, usage: !me.hideUsage, usageToggle: toggle('hideUsage'), compact: cls(me.compact, 'is-compact'), collapse: toggle('compact'),
    localChats: me.sessions.filter((x) => x.project === local.name).map((x) => listEntry(s, who, b, { sess: x, mac: who })),
    account: me.account === 'in' ? nameOf(who) : 'Sign in to Mainframe Cloud',
  };
}

function rememberTab(me) {
  if (me.route !== 'session' || !me.sid || me.tabs.includes(me.sid)) return;
  me.tabs.push(me.sid);
  if (me.tabs.length > 4) me.tabs.shift();
}

Object.assign(ACTIONS, {
  desktopToggle(s, p) {
    const me = s.people[p.who];
    me[p.field] = !me[p.field];
    if (p.field === 'searching') { me.compact = false; me.query = ''; }
  },
  filterSessions(s, p) { s.people[p.who].query = p.value; },
  returnChat(s, p) {
    const me = s.people[p.who];
    const current = findSession(s, me.sid);
    if (!current || !sessionAccess(s, p.who, current).allowed) me.sid = me.sessions[0].id;
    me.route = 'session';
  },
  closeTab(s, p) {
    const me = s.people[p.who];
    me.tabs = me.tabs.filter((id) => {
      const loc = findSession(s, id);
      return id !== p.sid && loc && sessionAccess(s, p.who, loc).allowed;
    });
    if (p.sid !== me.sid) return;
    me.sid = me.tabs[me.tabs.length - 1];
    me.route = me.sid ? 'session' : 'new';
  },
});
