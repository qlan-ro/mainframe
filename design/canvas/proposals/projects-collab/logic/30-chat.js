function msg(s, who, text, acts, extra) {
  return Object.assign({ id: nextId(s, 'm'), who, t: s.clock, text, acts: acts || [] }, extra || {});
}

function createArtifact(s, who, kind, pid = FN, q = '', worker = 'mac') {
  const me = s.people[who];
  const id = !q ? 'launch-note' : nextId(s, 'draft');
  const title = kind === 'html' ? 'Plans page prototype' : /brief/i.test(q) ? 'Launch brief' : 'Launch note';
  const body = kind === 'html' ? TEXT.pricing : pid === FN ? TEXT.launch : '# ' + title + '\n\n' + s.projects[pid].name + ' launches on 20 January.\n\n' + q;
  me.priv.push({ id, title, kind, worker, project: pid, body, t: s.clock });
  return msg(s, 'agent', 'I created a private draft. Review it before publishing.', [
    { label: 'Open ' + title, type: 'nav', arg: { route: 'artifact', art: id, pid } },
  ]);
}

function botAnswer(s, who, q, pid) {
  const proj = access(s, who, pid).proj;
  const t = q.toLowerCase();
  const asset = proj.artifacts.find((a) => t.includes(a.title.toLowerCase())) || proj.artifacts[0];
  if (asset && /where|asset|artifact|guide|style|icon|colou?r|checklist|spec/.test(t)) {
    const v = latest(asset);
    return msg(s, 'agent', 'The ' + asset.title + ' is in Shared › ' + asset.folder + '. The latest is v' + v.n + ', published by ' + nameOf(v.by) + ' at ' + hhmm(v.t) + '.', [
      { label: 'Open v' + v.n, type: 'nav', arg: { route: 'artifact', art: asset.id, pid } },
    ]);
  }
  if (/left|release|beta|print|task|status|next|summar|week/.test(t)) {
    const open = proj.tasks.filter((x) => x.status !== 'Done');
    const mine = open.filter((x) => x.assignee === who).map((x) => x.id).join(', ') || 'none';
    return msg(s, 'agent', open.length + ' ' + proj.name + ' tasks are open' + (proj.bot.due ? ' before ' + proj.bot.due : '') + '. Yours: ' + mine + '.', [
      { label: 'Open tasks', type: 'nav', arg: { route: 'tasks', pid } },
    ]);
  }
  return msg(s, 'agent', 'Simulated reply. I answer from the ' + proj.name + ' tasks, project knowledge and published artifacts you can open.');
}

function botState(s, who, pid) { const me = s.people[who]; return pid === FN ? me : (me.bots[pid] ||= { coord: [], coordDraft: '', coordBusy: false }); }

function saveKnowledge(s, who, pid, q) {
  const text = q.match(/^save to project knowledge:\s*(.+)$/i)?.[1]?.trim();
  if (!text) return;
  const acc = access(s, who, pid);
  if (!acc.live) return msg(s, 'agent', 'I can’t save this without access to the project.');
  acc.proj.knowledge.push(text);
  return msg(s, 'agent', 'Saved to project knowledge.');
}

function coordAnswer(s, who, q, pid, ref) {
  const saved = saveKnowledge(s, who, pid, q);
  if (saved) return saved;
  const pj = access(s, who, pid).proj;
  if (!pj) return msg(s, 'agent', 'This project is unavailable.');
  const proposal = proposeConsult(s, who, pid, q, ref);
  if (proposal) return proposal;
  if (/publish/i.test(q)) return msg(s, 'agent', 'Choose the draft and review it before publishing.', [
    { label: 'Open drafts', type: 'nav', arg: { route: 'artifacts', pid } }]);
  if (/prototype|plans page|html/i.test(q)) return createArtifact(s, who, 'html', pid, q, botHome(s.people[who], botState(s, who, pid)));
  if (/draft|write.*brief/i.test(q)) return createArtifact(s, who, 'md', pid, q, botHome(s.people[who], botState(s, who, pid)));
  if (/button|colou?r/i.test(q) && pj.knowledge.length) return msg(s, 'agent', pj.knowledge.at(-1));
  if (/launch ideas/i.test(q)) return msg(s, 'agent', 'Lead with the product demo. Follow up with a short launch note and an FAQ.');
  return botAnswer(s, who, q, pid);
}

Object.assign(ACTIONS, {
  coordSend(s, p) {
    const me = s.people[p.who];
    const pid = me.pid;
    const bot = botState(s, p.who, pid);
    const text = consultText(bot);
    bot.triggerAt = null;
    if (!text || !me.online || !workerAvailable(s, p.who, botHome(me, bot)) || bot.coordBusy) return;
    if (bot.mention) return requestConsult(s, p.who, pid, bot.mention, text);
    startCoordTurn(s, p.who, pid, text, bot.ref);
    bot.ref = null;
    bot.coordDraft = '';
  },
  coordReply(s, p) {
    const pid = p.pid || FN;
    const bot = botState(s, p.who, pid);
    if (holdBotReply(s, bot.coordWorker, 'coordReply', p)) return;
    bot.coordBusy = false;
    if (!access(s, p.who, pid).proj) return;
    const reply = coordAnswer(s, p.who, p.q, pid, p.ref);
    if (/issue number/i.test(p.instructions)) reply.text = (s.projects[pid].tasks[0]?.id || 'No issue assigned') + ' · ' + reply.text;
    if (/bullet/i.test(p.preference)) reply.text = '• ' + reply.text;
    reply.canFork = true;
    bot.coord.push(reply);
  },
  sessionInput(s, p) { const loc = findSession(s, p.sid); if (loc && loc.sess.owner === p.who) loc.sess.draft = p.value; },

  asstInput(s, p) { s.people[p.who].asstDraft = p.value; },
  asstSend(s, p) {
    const me = s.people[p.who];
    const text = (p.text || me.asstDraft).trim();
    if (!text || !me.online || me.asstBusy || !workerAvailable(s, p.who, botHome(me))) return;
    const file = me.assistantConfig?.pendingFile;
    if (file) { me.asst.push(msg(s, 'note', file.name + ' · ' + file.body)); delete me.assistantConfig.pendingFile; }
    startAssistantTurn(s, p.who, text);
    me.asstDraft = '';
  },
  asstReply(s, p) {
    const me = s.people[p.who];
    if (holdBotReply(s, me.assistantWorker, 'asstReply', p)) return;
    me.asstBusy = false;
    const t = p.q.toLowerCase();
    const pj = projectOptions(s, p.who).find(v => t.includes(v.name.toLowerCase()));
    if (pj) {
      const worker = botHome(me, botState(s, p.who, pj.id));
      if (worker === 'mac' ? !me.online : !s.workers.some(w => w.id === worker && w.online && canUse(s, p.who, w))) {
        me.asst.push(msg(s, 'agent', pj.bot.name + ' is unavailable. Reconnect ' + homeLabel(s, worker) + ' to ask again.'));
        return;
      }
      me.asst.push(msg(s, 'agent', pj.bot.name + ' · ' + botAnswer(s, p.who, p.q, pj.id).text,
        [{ label: 'Continue in ' + pj.name, type: 'nav', arg: { route: 'project', pid: pj.id } }]));
      return;
    }
    const open = me.todos.filter((x) => !x.done).length;
    const text = /plan|day|today/.test(t)
      ? 'You have ' + plural(open, 'open item', 'open items') + ' today. I suggest the printer reply first, then the work linked to your projects.'
      : 'Simulated reply. I can plan your day or ask a project coordinator a question for you.';
    me.asst.push(msg(s, 'agent', text));
  },
});
