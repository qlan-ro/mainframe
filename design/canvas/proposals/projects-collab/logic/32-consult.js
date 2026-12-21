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

function startConsult(s, who, { pid, bot, text, ref }) {
  const me = s.people[who], thread = botState(s, who, pid);
  const w = s.workers.find(v => v.id === bot.worker);
  if (!access(s, who, pid).live || !workerAvailable(s, who, botHome(me, thread)) ||
      !visibleBots(s, who, pid).includes(bot) || !workerAvailable(s, who, bot.worker)) {
    return { error: 'Bot unavailable. Nothing was sent.' };
  }
  if (ref && !attachmentOptions(s, who, pid).some(a => a.id === ref.id && a.body === ref.body && a.label === ref.label)) {
    return { error: 'The attachment changed. Attach it again and send a new request.' };
  }
  const x = { id: nextId(s, 's'), owner: who, pid, project: s.projects[pid].name, kind: 'specialist', agent: bot.name, botId: bot.id,
    sharedBot: !!bot.shared, title: bot.name + ' · ' + text.slice(0, 30), t: s.clock, worker: bot.worker, draft: '', status: 'idle',
    handoff: true, ref: ref?.label, messages: [msg(s, 'me', text)], steps: [] };
  if (ref) x.messages.push(msg(s, 'note', ref.label + '\n' + ref.body));
  (w || me).sessions.unshift(x);
  thread.coordWorker = botHome(me, thread);
  startReply(s, x, text);
  return { session: x };
}

function requestConsult(s, who, pid, bot, text) {
  const me = s.people[who], thread = botState(s, who, pid), ref = thread.ref;
  if (bot.shared && ref && !ref.shared) return toast(s, who, 'Remove the private draft before asking a shared bot.');
  const w = s.workers.find(v => v.id === bot.worker);
  const start = () => {
    const { error, session } = startConsult(s, who, { pid, bot, text, ref });
    if (error) return error;
    const [prefix, suffix] = thread.coordDraft.split(BOT_TOKEN);
    const mention = { prefix, suffix, name: bot.name };
    thread.coord.push(msg(s, 'me', prefix + '@' + bot.name + suffix, [], { mention }), msg(s, 'agent', 'Sent to ' + bot.name + '.', [sessionLink(session)]));
    thread.coordDraft = ''; thread.mention = null; thread.ref = null;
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

function proposeConsult(s, who, pid, question, ref) {
  const me = s.people[who];
  const request = question.replace(/^(?:please )?(?:have|ask) /i, '');
  if (request === question) return;
  const matches = visibleBots(s, who, pid).filter(b => request.toLowerCase().startsWith(b.name.toLowerCase() + ' '));
  if (matches.length !== 1 || matches[0].shared) return;
  const [bot] = matches;
  const text = request.slice(bot.name.length).trim().replace(/^to /i, '');
  if (!text) return;
  const task = { pid, bot, text, ref, worker: bot.worker };
  const automatic = s.later && me.delegation === 'auto' && me.payer === nameOf(who);
  if (automatic && me.left > 0) {
    const { session, error } = startConsult(s, who, task);
    if (error) return msg(s, 'agent', error);
    me.left -= 1;
    return msg(s, 'agent', 'Sent to ' + bot.name + '. ' + me.payer + ' pays. ' + plural(me.left, 'automatic job', 'automatic jobs') + ' left.', [sessionLink(session)]);
  }
  const offer = bot.name + ' on ' + homeLabel(s, bot.worker) + ' can ' + text + (ref ? '\nAttachment · ' + ref.label : '');
  const action = { type: 'specialistRun', arg: { pid }, kind: 'primary' };
  if (me.delegation === 'manual') return msg(s, 'agent', 'Manual · ' + offer,
    [{ ...action, label: 'Hand off to ' + bot.name }], { task });
  const reason = automatic ? 'Automatic allowance used up. Approve this job to continue.\n' : 'Ask first · ';
  return msg(s, 'agent', reason + offer, [
    { ...action, label: 'Approve' }, { type: 'specialistDecline', label: 'Decline', arg: { pid } },
  ], { task });
}

function resolveProposal(s, { who, pid, mid }, approve) {
  const me = s.people[who];
  const offer = botState(s, who, pid).coord.find(m => m.id === mid);
  if (me.pid !== pid || !offer?.task) return;
  if (approve) {
    if (offer.task.worker !== offer.task.bot.worker) return toast(s, who, 'The bot changed workers. Ask again to review the new destination.');
    const { session, error } = startConsult(s, who, offer.task);
    if (error) return toast(s, who, error);
    offer.acts = [sessionLink(session)];
    offer.note = 'Sent to ' + session.agent + '.';
  } else {
    offer.acts = [];
    offer.note = 'Declined. No work started.';
  }
  delete offer.task;
}

ACTIONS.specialistRun = (s, p) => resolveProposal(s, p, true);
ACTIONS.specialistDecline = (s, p) => resolveProposal(s, p, false);
