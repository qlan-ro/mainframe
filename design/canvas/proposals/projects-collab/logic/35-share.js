Object.assign(ACTIONS, {
  shareOpen(s, { who, sid }) {
    const loc = findSession(s, sid);
    if (!loc || loc.sess.owner !== who || !access(s, who, loc.sess.pid).live || !sessionAccess(s, who, loc).reach) return;
    s.people[who].info = false;
    s.people[who].dialog = { kind: 'share', pid: loc.sess.pid, sid, scope: 'project', ack: false, error: '' };
  },
  shareScope(s, p) { s.people[p.who].dialog.scope = p.value; },
  shareAck(s, p) { const d = s.people[p.who].dialog; d.ack = !d.ack; },
  shareConfirm(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    if (d?.kind !== 'share') return;
    const loc = findSession(s, d.sid);
    const pj = loc && s.projects[loc.sess.pid];
    if (!pj?.cloud || loc.sess.owner !== p.who || !isMember(s, p.who, pj) || !sessionAccess(s, p.who, loc).allowed) return;
    if (d.scope !== 'project' && !pj.members.includes(d.scope)) { d.error = 'Invite this person to the project first.'; return; }
    if (d.scope !== 'project' && loc.worker?.kind === 'project' && loc.worker.denied?.includes(d.scope)) {
      d.error = nameOf(d.scope) + ' needs access to ' + loc.worker.name + ' first.'; return;
    }
    if (!me.online) { d.error = 'You are offline. Nothing was shared.'; return; }
    if (!d.ack) { d.error = 'Confirm that you checked the transcript.'; return; }
    pj.shares = pj.shares.filter((x) => x.sid !== d.sid);
    pj.shares.push({ id: nextId(s, 'sh'), sid: d.sid, owner: p.who, title: loc.sess.title, scope: d.scope, revoked: false, t: s.clock });
    activity(s, p.who, 'shared the session ' + loc.sess.title + (d.scope === 'project' ? ' with the project' : ' with ' + nameOf(d.scope)), pj);
    logCloud(s, 'Session ' + loc.sess.title + ' shared read-only · history stays on ' + (loc.worker ? loc.worker.name : nameOf(p.who) + '’s Mac'));
    me.dialog = null;
    const viewer = other(p.who);
    if (shareFor(s, d.sid, viewer) && isMember(s, viewer, pj) && s.people[viewer].online) toast(s, viewer, nameOf(p.who) + ' shared the session ' + loc.sess.title + ' with you');
    toast(s, p.who, 'Shared read-only. You can revoke access at any time.');
  },
  shareRevoke(s, p) {
    allProjects(s).flatMap(pj => pj.shares).forEach((x) => { if (x.sid === p.sid) x.revoked = true; });
    const loc = findSession(s, p.sid);
    logCloud(s, 'Sharing stopped for ' + (loc ? loc.sess.title : 'a session'));
    toast(s, p.who, 'Sharing stopped. Existing forks stay with their owners.');
  },
  fork(s, p) {
    s.people[p.who].info = false;
    const loc = findSession(s, p.sid);
    const me = s.people[p.who];
    if (!loc || !sessionAccess(s, p.who, loc).share || !sessionAccess(s, p.who, loc).reach) return;
    const sid = nextId(s, 's');
    const complete = loc.sess.messages.slice();
    while (complete.length && (complete.at(-1).who === 'me' || complete.at(-1).streaming || complete.at(-1).ask)) complete.pop();
    const copied = clone(complete).map((m) => Object.assign(m, { acts: [], who: m.who === 'me' ? 'quoted' : m.who, name: m.who === 'me' ? nameOf(loc.sess.owner) : '' }));
    me.sessions.unshift({
      id: sid, pid: NONE, project: 'No project', title: 'Fork of ' + loc.sess.title, kind: 'fork', owner: p.who, worker: 'mac', status: 'idle', steps: [], draft: '', t: s.clock, forkOf: p.sid,
      messages: copied.concat([msg(s, 'note', 'Forked from ' + nameOf(loc.sess.owner) + '’s session at ' + hhmm(s.clock) + '. Later messages in the original are not copied.')]),
    });
    me.route = 'session';
    me.pid = NONE; me.sid = sid;
    toast(s, p.who, 'Forked into your private session');
  },

  taskOpen(s, p) { const me = s.people[p.who]; me.taskOpen = me.taskOpen === p.id ? null : p.id; me.taskDraft = ''; },
  taskDraft(s, p) { s.people[p.who].taskDraft = p.value; },
  taskAssign(s, p) { editTask(s, p, (t) => { t.assignee = p.value; return 'assigned ' + t.id + ' to ' + nameOf(p.value); }, p.value); },
  taskStatus(s, p) { editTask(s, p, (t) => { t.status = p.value; return 'moved ' + t.id + ' to ' + p.value; }); },
  taskComment(s, p) {
    const me = s.people[p.who];
    const text = me.taskDraft.trim();
    if (!text) return;
    editTask(s, p, (t) => { t.comments.push({ id: nextId(s, 'tc'), by: p.who, t: s.clock, text }); return 'commented on ' + t.id; });
    me.taskDraft = '';
  },
});

function editTask(s, p, fn, notify) {
  const acc = access(s, p.who);
  if (!acc.live) { toast(s, p.who, 'You are offline. Shared tasks change when you reconnect.'); return; }
  const pj = hubOf(s, acc.proj.id);
  const t = pj.tasks.find((x) => x.id === p.id);
  if (!t) return;
  const what = fn(t);
  activity(s, p.who, what, pj);
  const peer = other(p.who);
  if (pj.cloud && notify === peer && isMember(s, peer, pj) && s.people[peer].online) toast(s, peer, nameOf(p.who) + ' assigned ' + t.id + ' to you');
}
