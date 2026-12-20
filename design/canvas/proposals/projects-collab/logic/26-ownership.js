function leaveProject(s, who, pj) {
  pj.members = pj.members.filter(x => x !== who);
  pj.tasks.forEach(t => { if (t.assignee === who) t.assignee = ''; });
  endShares(s, who, pj);
  const me = s.people[who];
  if (me.online) quarantine(me, pj);
  else (me.pendingRemovals ||= []).push(pj.id);
  for (const worker of s.workers.filter(w => w.pid === pj.id && w.kind === 'project')) {
    if (!worker.denied?.includes(who)) (worker.denied ||= []).push(who);
  }
}

function membershipOptions(s, who, pj) {
  const me = s.people[who], peer = other(who);
  const owner = () => who === pj.owner && access(s, who, pj.id).live;
  if (!access(s, who, pj.id).live) return [];
  const actions = [button('Leave project', () => form(me, 'Leave ' + pj.name + '?',
    owner() ? 'Transfer ownership before leaving.' : 'You’ll lose access to shared work. Your private forks stay yours.',
    [], owner() ? 'Done' : 'Leave', () => {
      if (who === pj.owner) return;
      if (!access(s, who, pj.id).live) return 'Reconnect to leave.';
      leaveProject(s, who, pj);
      go(s, who, 'mywork', NONE);
    }))];
  if (!owner()) return actions;
  if (pj.members.includes(peer)) actions.unshift(button('Transfer ownership', () => form(me, 'Make ' + nameOf(peer) + ' the owner?',
    'You’ll stay a member. ' + nameOf(peer) + ' will manage members and project workers.', [], 'Transfer', () => {
      if (!owner() || !pj.members.includes(peer)) return 'Check membership before continuing.';
      pj.owner = peer;
      for (const w of s.workers) if (w.kind === 'project' && w.pid === pj.id) w.owner = peer;
      activity(s, who, 'transferred ownership to ' + nameOf(peer), pj);
    })));
  actions.push(button('Delete project…', () => form(me, 'Delete ' + pj.name + '?',
    'Members lose access to this project and its links. Files in connected folders stay where they are.', [], 'Delete project', () => {
      if (!owner()) return 'Only the current owner can delete this project.';
      for (const id of [...pj.members]) leaveProject(s, id, pj);
      pj.deleted = true;
      pj.invites = [];
      s.workers.filter(w => w.pid === pj.id && w.kind === 'project').forEach(w => { w.retired = true; w.online = false; });
      go(s, who, 'mywork', NONE);
    })));
  return actions;
}
