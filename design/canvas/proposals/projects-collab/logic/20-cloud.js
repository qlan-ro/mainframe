Object.assign(ACTIONS, {
  nav(s, p) {
    const me = s.people[p.who];
    me.route = p.route;
    if (p.art !== undefined) { me.art = p.art; me.ver = p.ver || null; me.artTab = p.tab || 'preview'; }
    if (p.sid !== undefined) me.sid = p.sid;
    if (p.pid) me.pid = p.pid;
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
    d.step = 'waiting';
    d.error = '';
    d.token = s.seq + 1;
    s.seq += 1;
    later(s, 1500, 'signinDone', { who: p.who, token: d.token });
  },
  signinCancel(s, p) {
    const me = s.people[p.who];
    const local = p.who === s.proj.owner && !s.proj.cloud;
    me.dialog = null;
    toast(s, p.who, local ? 'Sign-in cancelled. Fieldnotes stays local and your work is untouched.' : 'Sign-in cancelled. Nothing changed.');
  },
  signinDone(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    if (!d || d.kind !== 'signin' || d.token !== p.token) return;
    me.account = 'in';
    logCloud(s, nameOf(p.who) + ' signed in to Mainframe Cloud');
    if (d.then === 'invite') ACTIONS.inviteOpen(s, p);
    else if (d.then === 'worker') ACTIONS.workerOpen(s, { who: p.who, kind: d.kind2 || 'personal' });
    else me.dialog = null;
    toast(s, p.who, 'Signed in as ' + d.email);
  },

  inviteOpen(s, p) {
    const me = s.people[p.who];
    if (me.account !== 'in') { ACTIONS.signinOpen(s, { who: p.who, then: 'invite' }); return; }
    me.dialog = { kind: 'invite', step: 'form', email: PEOPLE.olivia.email, error: '' };
  },
  inviteEmail(s, p) { s.people[p.who].dialog.email = p.value; },
  inviteStep(s, p) { const d = s.people[p.who].dialog; d.step = p.step; d.error = ''; },
  inviteCancel(s, p) {
    s.people[p.who].dialog = null;
    toast(s, p.who, s.proj.cloud ? 'No invitation was sent.' : 'Nothing changed. Fieldnotes is still local and no invitation was sent.');
  },
  inviteConfirm(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    if (!me.online) { d.error = 'You are offline. Nothing was upgraded or sent.'; return; }
    if (!s.proj.cloud) {
      s.proj.cloud = true;
      logCloud(s, 'Fieldnotes moved to Mainframe Cloud in place · ID prj_fn7q2 kept');
      activity(s, p.who, 'moved Fieldnotes to Mainframe Cloud');
    }
    const target = SIDES.find((x) => PEOPLE[x].email === d.email.trim()) || '';
    s.proj.invites = s.proj.invites.filter((i) => i.email !== d.email.trim());
    s.proj.invites.push({ id: nextId(s, 'inv'), email: d.email.trim(), who: target, status: 'pending', t: s.clock });
    logCloud(s, 'Invitation for ' + d.email.trim() + ' is pending. Simulated, no email sent.');
    me.dialog = null;
    toast(s, p.who, 'Invitation sent to ' + d.email.trim());
    if (target && s.people[target].account === 'in' && s.people[target].online) toast(s, target, nameOf(p.who) + ' invited you to Fieldnotes');
  },
  inviteRespond(s, p) {
    const me = s.people[p.who];
    const inv = s.proj.invites.find((i) => i.id === p.id);
    if (!inv || inv.status !== 'pending' || !me.online) return;
    inv.status = p.accept ? 'accepted' : 'declined';
    if (!p.accept) { logCloud(s, nameOf(p.who) + ' declined the invitation'); toast(s, s.proj.owner, nameOf(p.who) + ' declined the invitation'); return; }
    if (!s.proj.members.includes(p.who)) s.proj.members.push(p.who);
    me.notice = null;
    if (!me.coord.length) me.coord.push(msg(s, 'agent', 'Hi ' + nameOf(p.who) + '. I’m Atlas, the Fieldnotes coordinator. This conversation is private to you. Ask about tasks, decisions or assets.'));
    logCloud(s, nameOf(p.who) + ' accepted and joined Fieldnotes');
    activity(s, p.who, 'joined Fieldnotes');
    toast(s, s.proj.owner, nameOf(p.who) + ' joined Fieldnotes');
    toast(s, p.who, 'You joined Fieldnotes');
    me.route = 'project';
    me.pid = FN;
  },
  inviteRevoke(s, p) {
    const inv = s.proj.invites.find((i) => i.id === p.id);
    if (!inv || inv.status !== 'pending') return;
    inv.status = 'cancelled';
    logCloud(s, 'Invitation for ' + inv.email + ' cancelled');
  },
  removeOpen(s, p) { s.people[p.who].dialog = { kind: 'remove', target: p.target }; },
  removeConfirm(s, p) {
    const me = s.people[p.who];
    const target = me.dialog.target;
    me.dialog = null;
    if (!me.online) { toast(s, p.who, 'You are offline. Membership was not changed.'); return; }
    s.proj.members = s.proj.members.filter((m) => m !== target);
    s.proj.shares.forEach((x) => { if (x.scope === target) x.revoked = true; });
    logCloud(s, nameOf(target) + ' was removed from Fieldnotes · access revoked');
    activity(s, p.who, 'removed ' + nameOf(target));
    toast(s, p.who, nameOf(target) + ' no longer has access to Fieldnotes');
    if (s.people[target].online) toast(s, target, nameOf(p.who) + ' removed you from Fieldnotes. Your drafts and forks stay on this Mac.');
  },

  setOnline(s, p) {
    const me = s.people[p.who];
    if (me.online === p.on) return;
    if (!p.on) {
      me.online = false;
      me.cache = isMember(s, p.who) && s.proj.cloud ? cacheFor(s) : null;
      me.wcache = isMember(s, p.who, s.waymark) ? cacheFor(s, s.waymark) : null;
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
    const pj = [FN, WM].map((id) => access(s, p.who, id).proj).find((x) => x && x.tasks.some((y) => y.id === p.id));
    const t = pj && pj.tasks.find((x) => x.id === p.id);
    if (!t || me.todos.some((x) => x.ref === t.id)) return;
    me.todos.push({ id: nextId(s, 'td'), text: t.id + ' ' + t.title, done: false, project: pj.name, ref: t.id });
    toast(s, p.who, 'Added a private reference to Today. The shared task is unchanged.');
  },
});

function reconnect(s, who) {
  const me = s.people[who];
  const hadCache = !!me.cache;
  me.cache = null;
  me.wcache = null;
  if (hadCache && !isMember(s, who)) {
    me.notice = 'removed';
    toast(s, who, 'Your access to Fieldnotes was removed while you were offline. Drafts stay on this Mac.');
  }
  Object.keys(me.drafts).forEach((id) => {
    const a = sharedById(s, id);
    const d = me.drafts[id];
    if (a && latest(a).n > d.base && isMember(s, who, projOfArt(s, id))) {
      d.conflict = true;
      toast(s, who, a.title + ' changed while you were offline (v' + latest(a).n + ' by ' + nameOf(latest(a).by) + '). Your draft is kept.');
    }
  });
  logCloud(s, nameOf(who) + ' reconnected · shared content refreshed, nothing published');
  resumeRuns(s);
}
