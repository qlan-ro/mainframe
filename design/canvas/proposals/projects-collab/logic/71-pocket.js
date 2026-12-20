function msPocket(s) {
  msTeam(s);
  const me = s.people.james;
  me.defaultWorker = me.coordWorker = me.assistantWorker = 'w-james';
  const ask = 'Where are the brand assets?';
  me.coord.push(msg(s, 'me', ask), botAnswer(s, 'james', ask, FN));
  me.asst.push(msg(s, 'me', 'What’s due today?'), msg(s, 'agent', 'Reply to the printer and check the Fieldnotes palette.'));
  for (const bot of s.specialists) {
    const host = s.workers.find(w => w.id === bot.worker) || me;
    const question = bot.shared ? 'Which colour should we use for launch?' : 'Check the palette';
    const answer = bot.shared ? bot.memory : 'The green works on white. Use a darker shade for small text.';
    host.sessions.unshift({ id: nextId(s, 's'), pid: FN, botId: bot.id, sharedBot: !!bot.shared, agent: bot.name, worker: bot.worker,
      project: s.projects[FN].name, kind: 'direct', owner: 'james', status: 'idle', t: s.clock, draft: '', title: question,
      messages: [msg(s, 'me', question), msg(s, 'agent', answer)], steps: [] });
  }
  go(s, 'james', 'project', FN);
  step(s, 'setOnline', { who: 'james', on: false });
  me.pocket.open = true;
  me.pocket.disabled = ['w-proj'];
}

function phoneWorkers(s, who) {
  const me = s.people[who];
  const mac = { id: 'mac', name: nameOf(who) + '’s Mac', kind: 'personal', online: me.online };
  return [mac, ...s.workers.filter(w => w.status === 'ready' && canUse(s, who, w))].map(w => {
    const enabled = !me.pocket.disabled.includes(w.id);
    return { id: w.id, name: w.name, enabled, connected: enabled && w.online,
      kind: w.kind === 'project' ? s.projects[w.pid].name : 'Personal',
      state: !w.online ? 'Offline' : enabled ? 'Connected' : 'Disconnected' };
  });
}

function phoneGroups(s, who, workers) {
  const me = s.people[who];
  const items = [{ title: 'Personal', rows: [{ key: 'asst', config: me.assistantConfig ||= {}, label: 'Personal assistant', worker: botHome(me),
    messages: me.asst, busy: me.asstBusy, reply: text => startAssistantTurn(s, who, text) }] }];
  const sessions = allSessions(s).filter(loc => (loc.sess.owner === who || loc.sess.sharedBot) &&
    sessionAccess(s, who, loc, true).allowed && !loc.sess.moved);
  for (const pj of allProjects(s)) {
    const rows = [];
    if (pj.id !== NONE) {
      if (!isMember(s, who, pj)) continue;
      const bot = botState(s, who, pj.id);
      rows.push({ key: 'coord:' + pj.id, config: bot, label: 'Coordinator', agent: pj.bot.name, worker: botHome(me, bot),
        messages: bot.coord, busy: bot.coordBusy, reply: text => startCoordTurn(s, who, pj.id, text) });
    }
    const here = sessions.filter(loc => loc.sess.pid === pj.id);
    const direct = x => x.botId && x.kind === 'direct' && x.owner === who;
    here.sort((a, z) => Number(!!direct(z.sess)) - Number(!!direct(a.sess)) || z.sess.t - a.sess.t);
    for (const { sess: x, worker } of here) {
      const mine = x.owner === who;
      const label = direct(x) ? x.agent : mine ? x.title : nameOf(x.owner) + ' · ' + x.title;
      rows.push({ key: x.id, config: x, label, agent: x.agent, worker: worker?.id || 'mac', messages: x.messages, shared: x.sharedBot,
        readOnly: !mine, busy: x.busy || ['approval', 'running'].includes(x.status),
        reply: text => { x.messages.push(msg(s, 'me', text)); x.t = s.clock; startReply(s, x, text); } });
    }
    if (rows.length) items.push({ title: pj.id === NONE ? 'Other sessions' : pj.name, rows });
  }
  for (const group of items) for (const row of group.rows) {
    row.project = group.title;
    row.host = workers.find(w => w.id === row.worker);
  }
  return items;
}

function phoneState(s, who) {
  const phone = s.people[who].pocket;
  const workers = phoneWorkers(s, who);
  const groups = phoneGroups(s, who, workers);
  const current = groups.flatMap(g => g.rows).find(r => r.key === phone.key);
  return { phone, workers, groups, current };
}

Object.assign(ACTIONS, {
  switchDevice(s, { who }) {
    const phone = s.people[who].pocket;
    phone.open = !phone.open;
  },
  phoneOpen(s, { who, key }) {
    const phone = s.people[who].pocket;
    if (key === 'workers') phone.previous = phone.key;
    phone.key = key;
  },
  phoneConnect(s, { who, id }) {
    const { phone, workers } = phoneState(s, who);
    if (!workers.some(w => w.id === id)) return;
    phone.disabled = phone.disabled.includes(id) ? phone.disabled.filter(k => k !== id) : [...phone.disabled, id];
  },
  phoneInput(s, { who, value }) {
    const { current, phone } = phoneState(s, who);
    if (current?.host?.connected && !current.readOnly) phone.drafts[current.key] = value;
  },
  phoneSend(s, { who }) {
    const { current, phone } = phoneState(s, who);
    const text = phone.drafts[phone.key]?.trim();
    if (!phone.open || !text || !current?.host?.connected || current.readOnly || current.busy) return;
    const file = phone.files?.[phone.key];
    if (file && current.shared) return;
    if (file) {
      current.messages.push(msg(s, 'note', file.name + ' · ' + file.body));
      delete phone.files[phone.key];
    }
    current.reply(text);
    delete phone.drafts[current.key];
  },
});
