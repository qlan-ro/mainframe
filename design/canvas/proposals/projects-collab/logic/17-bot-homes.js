function botHome(me, thread) {
  return (thread ? thread.coordWorker : me.assistantWorker) || me.defaultWorker || 'mac';
}

function homeLabel(s, id) {
  return id === 'mac' ? 'This Mac' : s.workers.find(w => w.id === id)?.name || 'Unavailable worker';
}

function personalWorkers(s, who) {
  return [{ id: 'mac', name: 'This Mac' }, ...s.workers.filter(w =>
    w.kind === 'personal' && canUse(s, who, w) && w.status === 'ready')];
}

function homeSetting(s, who, b, kind, pid, specialist) {
  const me = s.people[who], thread = pid && botState(s, who, pid);
  const stored = kind === 'default' ? me.defaultWorker || 'mac' : specialist ? specialist.worker :
    thread ? thread.coordWorker : me.assistantWorker;
  const id = stored || me.defaultWorker || 'mac';
  const used = specialist ? allSessions(s).some(l => l.sess.botId === specialist.id) :
    kind !== 'default' && (thread ? thread.coord : me.asst).some(m => m.who === 'me');
  const choices = personalWorkers(s, who).map(w => ({ value: w.id, label: w.name }));
  if (kind !== 'default' && !specialist) choices.unshift({ value: 'default', label: 'Default · ' + homeLabel(s, me.defaultWorker || 'mac') });
  if (!choices.some(w => w.value === id)) choices.push({ value: id, label: homeLabel(s, id) + ' · unavailable' });
  return { choices, value: stored || 'default', locked: used,
    select: b.val('setBotHome', { kind, pid, botId: specialist?.id }) };
}

ACTIONS.setBotHome = (s, { who, kind, pid, botId, value }) => {
  const me = s.people[who];
  if (value !== 'default' && !personalWorkers(s, who).some(w => w.id === value)) return;
  const id = value === 'default' ? undefined : value;
  if (kind === 'default') me.defaultWorker = id;
  if (kind === 'assistant' && !me.asst.some(m => m.who === 'me')) me.assistantWorker = id;
  if (kind === 'coord' && access(s, who, pid).proj) {
    const thread = botState(s, who, pid);
    if (!thread.coord.some(m => m.who === 'me')) thread.coordWorker = id;
  }
  if (kind === 'specialist') {
    const bot = s.specialists.find(v => v.id === botId && v.owner === who && !v.shared);
    if (!bot || !id || allSessions(s).some(l => l.sess.botId === botId)) return;
    bot.worker = id;
    for (const f of Object.values(me.prompts || {})) if (f.botId === botId) f.worker = id;
  }
};

function startCoordTurn(s, who, pid, text, ref) {
  const me = s.people[who], bot = botState(s, who, pid);
  bot.coordWorker = botHome(me, bot);
  bot.coord.push(msg(s, 'me', text + (ref ? '\n' + ref.label : '')));
  bot.coordBusy = true;
  later(s, 900, 'coordReply', { who, q: text, pid, ref, instructions: s.projects[pid].bot.instructions, preference: me.personal[pid] });
}

function startAssistantTurn(s, who, text) {
  const me = s.people[who];
  me.assistantWorker = botHome(me);
  me.asst.push(msg(s, 'me', text));
  me.asstBusy = true;
  later(s, 900, 'asstReply', { who, q: text });
}

function holdBotReply(s, worker, type, payload) {
  const host = s.workers.find(w => w.id === worker);
  if (!host || host.online) return false;
  (host.heldReplies ||= []).push({ type, payload });
  return true;
}

function botThreadCount(s, who, worker) {
  const me = s.people[who];
  const personal = me.assistantWorker === worker && me.asst.some(m => m.who === 'me');
  const coordinators = [me, ...Object.values(me.bots).filter(bot => bot !== me.bots[FN])];
  return Number(personal) + coordinators.filter(bot => bot.coordWorker === worker && bot.coord.some(m => m.who === 'me')).length;
}
