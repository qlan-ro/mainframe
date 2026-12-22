const projOfInvite = (s, id) => allProjects(s).find((pj) => pj.invites.some((i) => i.id === id));

function workerAccessHint(s, who, pj) {
  const denied = s.workers.some(w => w.kind === 'project' && w.pid === pj.id && !w.retired && w.denied?.includes(who));
  return denied ? 'Ask ' + nameOf(pj.owner) + ' to restore worker access.' : '';
}

Object.assign(ACTIONS, {
  inviteOpen(s, p) {
    const me = s.people[p.who];
    if (me.account !== 'in') { ACTIONS.signinOpen(s, { who: p.who, then: 'invite' }); return; }
    const pj = hubOf(s, me.pid);
    const peer = other(p.who);
    me.dialog = { kind: 'invite', pid: pj.id, step: 'form', email: pj.members.includes(peer) ? '' : PEOPLE[peer].email, error: '' };
  },
  inviteEmail(s, p) { s.people[p.who].dialog.email = p.value; },
  inviteStep(s, p) { const d = s.people[p.who].dialog; d.step = p.step; d.error = ''; },
  inviteCancel(s, p) {
    const me = s.people[p.who];
    const pj = hubOf(s, me.dialog.pid);
    me.dialog = null;
    toast(s, p.who, pj.cloud ? 'No invitation was sent.' : 'Nothing changed. ' + pj.name + ' is still local and no invitation was sent.');
  },
  inviteConfirm(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    const pj = hubOf(s, d.pid);
    const email = d.email.trim();
    const target = SIDES.find((x) => PEOPLE[x].email === email) || '';
    if (!target) { d.error = 'Use ' + PEOPLE[other(p.who)].email + ' for this simulation.'; d.step = 'form'; return; }
    if (!me.online) { d.error = 'You are offline. Nothing was upgraded or sent.'; return; }
    if (target && pj.members.includes(target)) { d.error = nameOf(target) + ' is already a member of ' + pj.name + '.'; return; }
    if (!pj.cloud) {
      pj.cloud = true;
      logCloud(s, pj.name + ' moved to Mainframe Cloud in place · ID ' + pj.id + ' kept');
      activity(s, p.who, 'moved ' + pj.name + ' to Mainframe Cloud', pj);
    }
    pj.invites = pj.invites.filter((i) => i.email !== email);
    pj.invites.push({ id: nextId(s, 'inv'), email, who: target, status: 'pending', t: s.clock });
    logCloud(s, 'Invitation for ' + email + ' is pending. Simulated, no email sent.');
    me.dialog = null;
    toast(s, p.who, 'Invitation sent to ' + email);
    if (target && s.people[target].account === 'in' && s.people[target].online) toast(s, target, nameOf(p.who) + ' invited you to ' + pj.name);
  },
  inviteRespond(s, p) {
    const me = s.people[p.who];
    const pj = projOfInvite(s, p.id);
    const inv = pj && pj.invites.find((i) => i.id === p.id);
    if (inv?.who !== p.who || me.account !== 'in' || !inv || inv.status !== 'pending' || !me.online) return;
    inv.status = p.accept ? 'accepted' : 'declined';
    if (!p.accept) { logCloud(s, nameOf(p.who) + ' declined the invitation'); toast(s, pj.owner, nameOf(p.who) + ' declined the invitation'); return; }
    if (!pj.members.includes(p.who)) pj.members.push(p.who);
    me.removedFrom = me.removedFrom.filter((id) => id !== pj.id);
    const thread = botState(s, p.who, pj.id);
    if (!thread.coord.length) thread.coord.push(msg(s, 'agent', botHello(pj, p.who).text));
    logCloud(s, nameOf(p.who) + ' accepted and joined ' + pj.name);
    activity(s, p.who, 'joined ' + pj.name, pj);
    toast(s, pj.owner, nameOf(p.who) + ' joined ' + pj.name);
    toast(s, p.who, ('You joined ' + pj.name + '. ' + workerAccessHint(s, p.who, pj)).trim());
    me.route = 'project';
    me.pid = pj.id;
  },
  inviteRevoke(s, p) {
    const pj = projOfInvite(s, p.id);
    const inv = pj && pj.invites.find((i) => i.id === p.id);
    if (pj?.owner !== p.who || !s.people[p.who].online || !inv || inv.status !== 'pending') return;
    inv.status = 'cancelled';
    logCloud(s, 'Invitation for ' + inv.email + ' cancelled');
  },
  removeOpen(s, p) { s.people[p.who].dialog = { kind: 'remove', target: p.target, pid: s.people[p.who].pid }; },
  removeConfirm(s, p) {
    const me = s.people[p.who];
    const { target, pid } = me.dialog;
    const pj = hubOf(s, pid);
    me.dialog = null;
    if (!me.online) { toast(s, p.who, 'You are offline. Membership was not changed.'); return; }
    leaveProject(s, target, pj);
    logCloud(s, nameOf(target) + ' was removed from ' + pj.name + ' · access revoked');
    activity(s, p.who, 'removed ' + nameOf(target), pj);
    toast(s, p.who, nameOf(target) + ' no longer has access to ' + pj.name);
    if (s.people[target].online) toast(s, target, nameOf(p.who) + ' removed you from ' + pj.name + '. Private forks stay yours.');
  },
});
