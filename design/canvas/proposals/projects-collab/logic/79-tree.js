function projectSessions(s, who, pid, b) {
  const me = s.people[who], filter = me.filters[pid] || 'All', byStatus = me.groups[pid] === 'Status';
  const sessions = allSessions(s).filter(loc => loc.sess.pid === pid && sessionAccess(s, who, loc).allowed)
    .sort((a, z) => z.sess.t - a.sess.t);
  const items = sessions.map(loc => {
    const x = loc.sess, row = listEntry(s, who, b, loc);
    const status = x.status === 'approval' ? 'Needs you' : x.busy || x.status === 'running' ? 'Running' : 'Other';
    const children = sessions.filter(l => l.sess.parent === x.id);
    return { ...row, status, group: byStatus ? status : row.section, parent: x.parent, expandable: children.length > 0,
      child: x.parent ? 'child' : '', fold: b.on('fold', { id: x.id }), folded: me.folded[x.id] ? '›' : '⌄' };
  });
  const result = [];
  const matches = x => x.title.toLowerCase().includes(me.query.trim().toLowerCase()) &&
    (filter === 'All' || filter === x.status || (filter === 'Shared with me' && x.section === 'Shared with you'));
  const roots = items.filter(x => !x.parent || !items.some(y => y.id === x.parent) || me.query || filter !== 'All');
  for (const group of byStatus ? ['Needs you', 'Running', 'Other'] : ['Pinned', 'Shared with you', 'Today', 'Yesterday', 'Earlier']) {
    const rows = roots.filter(x => x.group === group && matches(x));
    if (!rows.length) continue;
    if (byStatus || group === 'Shared with you') rows[0].heading = group;
    for (const x of rows) {
      result.push(x);
      if (!me.folded[x.id] && filter === 'All' && !me.query) result.push(...items.filter(y => y.parent === x.id));
    }
  }
  return result;
}

function treeView(s, who, b) {
  const me = s.people[who], all = projectOptions(s, who);
  const projects = all.filter(p => !me.hidden.includes(p.id)).map(p => {
    const pid = p.id, rows = projectSessions(s, who, pid, b);
    const open = b.on('nav', { pid, route: 'project' });
    return { name: p.name, letter: p.letter, open, current: cls(me.pid === pid && me.route === 'project'),
      toggle: b.on('fold', { id: pid }), expanded: !me.folded[pid] || !!me.query,
      foldName: (me.folded[pid] ? 'Expand ' : 'Collapse ') + p.name, arrow: me.folded[pid] ? '›' : '⌄',
      create: b.on('botForm', { pid }), session: b.on('newChat', { pid }), filter: b.on('sessionFilter', { pid }),
      bots: visibleBots(s, who, pid).map(bot => ({
        name: bot.name, hint: bot.shared ? 'Shared' : '', open: b.on('openBot', { bot, pid }),
        current: cls(me.route === 'new' && me.pid === pid && me.fresh.botId === bot.id),
      })), rows, none: !rows.length, filterName: me.filters[pid] === 'All' ? '' : me.filters[pid] || '',
    };
  });
  return { projects, empty: !all.length, add: b.on('addProject'), filter: b.on('projectFilter'),
    loose: projectSessions(s, who, NONE, b) };
}
