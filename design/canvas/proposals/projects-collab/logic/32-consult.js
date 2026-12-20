function attachmentOptions(s, who, pid) {
  const privateItems = s.people[who].priv.filter(a => a.project === pid && workerAvailable(s, who, a.worker));
  const shared = access(s, who, pid).proj?.artifacts || [];
  return [...privateItems, ...shared].map(a => ({ id: a.id, shared: !!a.versions,
    label: a.title + (a.versions ? ' · v' + latest(a).n : ' · private'), body: a.versions ? latest(a).body : a.body }));
}

function coordActions(s, who, pid, mention) {
  const me = s.people[who], thread = botState(s, who, pid);
  const items = attachmentOptions(s, who, pid);
  const choices = visibleBots(s, who, pid);
  const buttons = [];
  if (!thread.mention) buttons.push(button('@ Mention', mention));
  if (thread.ref) buttons.push(button(thread.ref.label + ' ×', () => { thread.ref = null; }));
  else if (items.length) buttons.push(button('Attach artifact', () => form(me, 'Attach artifact', 'Only this version goes with your request.',
    [fieldDef('Artifact', items[0].id, items.map(i => ({ label: i.label, value: i.id })))], 'Attach',
    id => { thread.ref = items.find(i => i.id === id); })));
  if (s.later && choices.length >= 2) buttons.push(button('Invite bots · after first release', () => roundtable(s, who, pid)));
  return buttons;
}

function requestConsult(s, who, pid, bot, text) {
  const me = s.people[who], thread = botState(s, who, pid), ref = thread.ref;
  if (bot.shared && ref && !ref.shared) return toast(s, who, 'Remove the private draft before asking a shared bot.');
  const w = s.workers.find(v => v.id === bot.worker);
  const start = () => {
    if (!access(s, who, pid).live || !workerAvailable(s, who, botHome(me, thread)) || !visibleBots(s, who, pid).includes(bot) || !workerAvailable(s, who, bot.worker)) return 'Bot unavailable. Nothing was sent.';
    if (ref && !attachmentOptions(s, who, pid).some(a => a.id === ref.id && a.body === ref.body && a.label === ref.label)) return 'The attachment changed. Cancel and attach it again.';
    const x = { id: nextId(s, 's'), owner: who, pid, project: s.projects[pid].name, kind: 'specialist', agent: bot.name, botId: bot.id,
      sharedBot: !!bot.shared, title: bot.name + ' · ' + text.slice(0, 30), t: s.clock, worker: bot.worker, draft: '', status: 'idle',
      handoff: true, ref: ref?.label, messages: [msg(s, 'me', text)], steps: [] };
    if (ref) x.messages.push(msg(s, 'note', ref.label + '\n' + ref.body));
    (w || me).sessions.unshift(x);
    thread.coordWorker = botHome(me, thread);
    const [prefix, suffix] = thread.coordDraft.split(BOT_TOKEN);
    const mention = { prefix, suffix, name: bot.name };
    thread.coord.push(msg(s, 'me', prefix + '@' + bot.name + suffix, [], { mention }), msg(s, 'agent', 'Sent to ' + bot.name + '.', [sessionLink(x)]));
    thread.coordDraft = ''; thread.mention = null; thread.ref = null;
    startReply(s, x, text);
  };
  if (bot.shared) {
    const preview = ['Everyone with project and worker access can read this new session.',
      bot.name + ' · ' + (w?.name || 'Worker unavailable') + ' · ' + (w?.providers[0]?.label || 'Provider unavailable'),
      text, ref?.label, ref?.body, 'Earlier Home messages stay private.'].filter(Boolean).join('\n\n');
    return form(me, 'Ask ' + bot.name + '?', preview, [], 'Send to shared bot', start);
  }
  const error = start();
  if (error) toast(s, who, error);
}
