Object.assign(ACTIONS, {
  nav(s, p) {
    const me = s.people[p.who];
    me.info = false;
    me.route = p.route;
    if (p.art !== undefined) { me.commentDraft = ''; me.cmpA = me.cmpB = null; me.art = p.art; me.ver = p.ver || null; me.artTab = p.tab || 'preview'; }
    if (p.sid !== undefined) me.sid = p.sid;
    if (p.pid) me.pid = p.pid;
    if (p.sid) me.pid = findSession(s, p.sid)?.sess.pid || me.pid;
    if (p.route === 'project') me.folded[me.pid] = false;
    if (p.setTab) me.setTab = p.setTab;
  },
  toastDone(s, p) { const me = s.people[p.who]; me.toasts = me.toasts.filter((t) => t.id !== p.id); },
  closeDialog(s, p) { s.people[p.who].dialog = null; },

  signinOpen(s, p) {
    const me = s.people[p.who];
    me.dialog = { kind: 'signin', step: 'form', email: PEOPLE[p.who].email, then: p.then || '', token: 0 };
  },
  signinEmail(s, p) { s.people[p.who].dialog.email = p.value; },
  signinStart(s, p) {
    const d = s.people[p.who].dialog;
    if (!s.people[p.who].online) { d.error = 'You are offline. Connect to sign in.'; return; }
    if (d.email.trim() !== PEOPLE[p.who].email) { d.error = 'Use ' + PEOPLE[p.who].email + ' for this demo account.'; return; }
    d.step = 'waiting';
    d.error = '';
    d.token = s.seq + 1;
    s.seq += 1;
    later(s, 1500, 'signinDone', { who: p.who, token: d.token });
  },
  signinCancel(s, p) {
    const me = s.people[p.who];
    const pj = hubOf(s, me.pid);
    me.dialog = null;
    toast(s, p.who, p.who === pj.owner && !pj.cloud ? 'Sign-in cancelled. ' + pj.name + ' stays local and your work is untouched.' : 'Sign-in cancelled. Nothing changed.');
  },
  signinDone(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    if (!d || d.kind !== 'signin' || d.token !== p.token) return;
    if (!me.online) { d.step = 'form'; d.error = 'Reconnect and try again.'; return; }
    me.account = 'in';
    syncRemovals(s, p.who);
    logCloud(s, nameOf(p.who) + ' signed in to Mainframe Cloud');
    if (d.then === 'invite') ACTIONS.inviteOpen(s, p);
    else me.dialog = null;
    toast(s, p.who, 'Signed in as ' + d.email);
  },

  setOnline(s, p) {
    const me = s.people[p.who];
    if (me.online === p.on) return;
    if (!p.on) {
      me.online = false;
      me.caches = {};
      allProjects(s).forEach((pj) => { if (pj.cloud && isMember(s, p.who, pj)) me.caches[pj.id] = cacheFor(s, pj); });
      logCloud(s, nameOf(p.who) + '’s Mac went offline');
      return;
    }
    me.online = true;
    reconnect(s, p.who);
  },
  todoToggle(s, p) { const t = s.people[p.who].todos.find((x) => x.id === p.id); if (t) t.done = !t.done; },
  todoInput(s, p) { s.people[p.who].newTodo = p.value; },
  todoAdd(s, p) {
    const me = s.people[p.who];
    const text = (p.text || me.newTodo).trim();
    if (!text) return;
    me.todos.push({ id: nextId(s, 'td'), text, done: false, project: p.project || '' });
    if (!p.text) me.newTodo = '';
    if (p.text) toast(s, p.who, 'Added to your Today list. Only you can see it.');
  },
  todoAddRef(s, p) {
    const me = s.people[p.who];
    const pj = Object.keys(s.projects).map((id) => access(s, p.who, id).proj).find((x) => x && x.tasks.some((y) => y.id === p.id));
    const t = pj && pj.tasks.find((x) => x.id === p.id);
    if (!t || me.todos.some((x) => x.ref === t.id)) return;
    me.todos.push({ id: nextId(s, 'td'), text: t.id + ' ' + t.title, done: false, project: pj.name, ref: t.id });
    toast(s, p.who, 'Added a private reference to Today. The shared task is unchanged.');
  },
});

function syncRemovals(s, who) {
  const me = s.people[who];
  if (me.account !== 'in') return;
  for (const id of me.pendingRemovals || []) {
    const pj = hubOf(s, id);
    quarantine(me, pj);
    toast(s, who, 'You lost access to ' + pj.name + ' while offline. Drafts from shared versions are locked.');
  }
  me.pendingRemovals = [];
}

function reconnect(s, who) {
  const me = s.people[who];
  syncRemovals(s, who);
  for (const pj of allProjects(s).filter(x => isMember(s, who, x))) {
    const thread = botState(s, who, pj.id);
    thread.coord.push(...(thread.notices || []));
    thread.notices = [];
  }
  me.caches = {};
  Object.keys(me.drafts).forEach((id) => {
    const d = me.drafts[id];
    const a = findShared(access(s, who, d.project).proj, id);
    if (hasConflict(a, d)) {
      toast(s, who, a.title + ' changed while you were offline (v' + latest(a).n + ' by ' + nameOf(latest(a).by) + '). Your draft is kept.');
    }
  });
  logCloud(s, nameOf(who) + ' reconnected · shared content refreshed, nothing published');
  resumeRuns(s);
}
