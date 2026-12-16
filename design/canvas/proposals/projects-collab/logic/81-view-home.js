function homeView(s, who, b) {
  const me = s.people[who];
  const invites = me.account === 'in' && me.online ? s.proj.invites.filter((i) => i.who === who && i.status === 'pending') : [];
  const assigned = [FN, WM].map((id) => access(s, who, id).proj).filter((pj) => pj && pj.cloud)
    .flatMap((pj) => pj.tasks.filter((t) => t.assignee === who && t.status !== 'Done'));
  const onToday = (t) => me.todos.some((x) => x.ref === t.id);
  return {
    todos: me.todos.map((t) => ({ text: t.text, done: t.done, doneCls: t.done ? 'is-done' : '', project: t.project, hasProject: !!t.project, toggle: b.on('todoToggle', { id: t.id }) })),
    openCount: plural(me.todos.filter((t) => !t.done).length, 'open item', 'open items'),
    newTodo: me.newTodo, todoInput: b.val('todoInput'), todoAdd: b.on('todoAdd'), todoKey: b.key('todoAdd'), cantAdd: !me.newTodo.trim(),
    invites: invites.map((i) => ({
      from: nameOf(s.proj.owner), text: nameOf(s.proj.owner) + ' invited you to Fieldnotes',
      accept: b.on('inviteRespond', { id: i.id, accept: true }), decline: b.on('inviteRespond', { id: i.id, accept: false }),
    })),
    hasInvites: invites.length > 0,
    assigned: assigned.map((t) => ({ id: t.id, title: t.title, status: t.status, added: onToday(t), canAdd: !onToday(t), add: b.on('todoAddRef', { id: t.id }) })),
    hasAssigned: assigned.length > 0, noAssigned: assigned.length === 0,
    assignedEmpty: me.account === 'in' ? 'Nothing assigned to you in your projects.' : 'Sign in to see work assigned to you in shared projects.',
    asst: me.asst.map((m) => msgView(m, b, false, 'Assistant')),
    asstDraft: me.asstDraft, asstInput: b.val('asstInput'), asstSend: b.on('asstSend'), asstKey: b.key('asstSend'), asstBusy: !!me.asstBusy,
    asstOff: !me.online, asstCant: !me.online || !me.asstDraft.trim(),
    asstPlaceholder: me.online ? 'Ask your assistant' : 'Offline. Your assistant needs a connection.',
    chips: [
      { label: 'Plan my day', run: b.on('asstSend', { text: 'Plan my day' }) },
      { label: 'Ask Fieldnotes when we launch', run: b.on('asstSend', { text: 'Ask Fieldnotes when we launch' }) },
    ],
  };
}

function attentionList(s, who, proj, b) {
  const me = s.people[who];
  const out = [];
  proj.tasks.filter((t) => t.assignee === who && t.status !== 'Done').slice(0, 2).forEach((t) => out.push({ text: t.id + ' ' + t.title + ' is assigned to you', on: b.on('nav', { route: 'tasks' }) }));
  allSessions(s).filter((l) => l.sess.owner === who && l.sess.status === 'approval').forEach((l) => out.push({ text: l.sess.title + ' needs your approval', on: b.on('nav', { route: 'session', sid: l.sess.id }) }));
  Object.keys(me.drafts).forEach((id) => { if (me.drafts[id].conflict) out.push({ text: me.drafts[id].title + ' changed since your draft', on: b.on('nav', { route: 'artifact', art: id, tab: 'edit' }) }); });
  if (proj.id === FN && who === s.proj.owner) s.proj.invites.filter((i) => i.status === 'pending').forEach((i) => out.push({ text: 'Invitation for ' + i.email + ' is pending', on: b.on('nav', { route: 'settings', setTab: 'members' }) }));
  return out;
}

function projectView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  const proj = acc.proj;
  if (!proj) return { ok: false };
  const att = attentionList(s, who, proj, b);
  const open = proj.tasks.filter((t) => t.status !== 'Done');
  const wm = proj.id === WM;
  const bot = wm ? proj.bot.name : 'Atlas';
  const thread = botState(s, who, proj.id);
  const priv = privFor(me);
  return {
    ok: true, name: proj.name, letter: proj.letter, bot, botLabel: bot + ', your private project conversation', botBusy: bot + ' is replying…', botAsk: 'Message ' + bot,
    subtitle: proj.cloud ? 'Cloud project · ' + plural(proj.members.length, 'member', 'members') : 'Local project on this Mac · only you',
    attention: att, hasAttention: att.length > 0, noAttention: att.length === 0,
    tasks: open.slice(0, 4).map((t) => ({ id: t.id, title: t.title, status: t.status, who: t.assignee ? nameOf(t.assignee) : 'Unassigned' })),
    taskCount: plural(open.length, 'open', 'open'),
    activity: proj.activity.slice(0, 5).map((a) => ({ time: hhmm(a.t), who: nameOf(a.who), text: a.text })),
    assets: proj.artifacts.map((a) => ({ title: a.title, meta: a.folder + ' · v' + latest(a).n + ' · ' + nameOf(latest(a).by), on: b.on('nav', { route: 'artifact', art: a.id }) })),
    hasAssets: proj.artifacts.length > 0,
    privNote: priv.length ? plural(priv.length, 'private draft', 'private drafts') + ' only you can see' : '',
    hasPriv: priv.length > 0,
    privOn: b.on('nav', { route: 'artifacts' }),
    decisions: proj.decisions,
    allTasks: b.on('nav', { route: 'tasks' }),
    allAssets: b.on('nav', { route: 'artifacts' }),
    coord: thread.coord.map((m) => msgView(m, b, false, bot)),
    coordDraft: thread.coordDraft, coordInput: b.val('coordInput'), coordSend: b.on('coordSend'), coordKey: b.key('coordSend'), coordBusy: !!thread.coordBusy,
    coordOff: !me.online, coordCant: !me.online || !thread.coordDraft.trim(),
    coordPlaceholder: me.online ? 'Ask ' + bot + ' about ' + proj.name : 'Offline. ' + bot + ' needs a connection to reply.',
    chips: wm ? cairnChips(b) : [
      { label: 'Where are the brand assets?', run: b.on('coordSend', { text: 'Where are the brand assets?' }) },
      { label: 'Draft a launch note', run: b.on('coordSend', { text: 'Draft a launch note' }) },
      { label: 'Prototype the plans page', run: b.on('coordSend', { text: 'Prototype the plans page in HTML' }) },
      { label: 'Ask Iris to review the palette', run: b.on('coordSend', { text: 'Ask Iris to review the palette' }) },
      { label: 'Publish my draft', run: b.on('coordSend', { text: 'Publish my draft' }) },
    ],
    chipsOff: !me.online,
  };
}

function cairnChips(b) {
  return [
    { label: 'What is left for 2.0?', run: b.on('coordSend', { text: 'What is left for 2.0?' }) },
    { label: 'Where is the route style guide?', run: b.on('coordSend', { text: 'Where is the route style guide?' }) },
  ];
}

function tasksView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  if (!acc.proj) return { rows: [] };
  const people = [{ value: '', label: 'Unassigned' }].concat(acc.proj.members.map((m) => ({ value: m, label: nameOf(m) })));
  return {
    readOnly: !acc.live,
    note: acc.local ? 'Local tasks. Invite someone to share them.' : acc.live ? 'Shared with every member of ' + acc.proj.name + '.' : 'Offline. Showing cached tasks. Changes wait for a connection.',
    people,
    rows: acc.proj.tasks.map((t) => ({
      id: t.id, title: t.title, status: t.status, assignee: t.assignee, open: me.taskOpen === t.id, toggle: b.on('taskOpen', { id: t.id }),
      expanded: me.taskOpen === t.id ? 'true' : 'false',
      assign: b.val('taskAssign', { id: t.id }), setStatus: b.val('taskStatus', { id: t.id }),
      commentCount: t.comments.length ? plural(t.comments.length, 'comment', 'comments') : 'No comments',
      comments: t.comments.map((c) => ({ by: nameOf(c.by), time: hhmm(c.t), text: c.text })),
      draft: me.taskDraft, draftInput: b.val('taskDraft'), comment: b.on('taskComment', { id: t.id }), cant: !acc.live || !me.taskDraft.trim(),
    })),
  };
}
