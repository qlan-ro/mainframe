function sessionOptions(s, who, loc, ac, shares) {
  const x = loc.sess, result = [];
  if (!ac.owner) return [];
  if (x.moved) return [button('Open continuation', () => go(s, who, 'session', x.pid, { sid: x.moved }))];
  if (x.parent) result.push(button('Parent', () => go(s, who, 'session', x.pid, { sid: x.parent })));
  if (!ac.reach) return result;
  if (x.busy || x.status === 'running') result.push(button('Stop', () => {
    x.busy = false; x.status = 'stopped'; x.ticket = null;
    x.messages.push(msg(s, 'note', 'Stopped.'));
    if (x.handoff) reportBack(s, x, 'Stopped.');
  }));
  if (x.kind === 'direct' && !x.botId && !x.busy && !shares.length && x.folder) {
    result.push(button('Continue elsewhere', () => ACTIONS.move(s, { who, sid: x.id })));
  }
  return result;
}

function macBuild(s, x, request, folder) {
  const me = s.people[x.owner];
  if (!folder) {
    x.buildRequest = request;
    return msg(s, 'agent', 'Which project folder should I use on your Mac?');
  }
  const child = { id: nextId(s, 's'), owner: x.owner, parent: x.id, pid: x.pid, project: x.project, title: request, worker: 'mac',
    folder, t: s.clock, status: 'idle', kind: 'direct', steps: [], messages: [msg(s, 'me', request)] };
  me.sessions.unshift(child);
  startReply(s, child, request);
  return msg(s, 'agent', 'I started the build on your Mac.');
}

function sessionLink(x) {
  return { label: 'Open ' + x.title.slice(0, 35), type: 'nav', arg: { route: 'session', sid: x.id } };
}

function fileReply(s, x, text) {
  const files = sessionFiles(s, x);
  const name = text.match(/[\w-]+\.(?:txt|md|csv|html|js)\b/i)?.[0] || 'brief.md';
  if (/create|write|save|draft/i.test(text)) {
    const body = text.match(/(?:containing|with the text|saying)\s+["“]?(.+?)[”".]?$/i)?.[1] ||
      '# ' + x.project + ' launch\n\nLaunch on 20 January.\n\n' + text;
    files[name] = body.replace(/ in my working folder[.]?$/i, '');
  }
  if (!(name in files)) return msg(s, 'agent', 'I can’t see ' + name + ' in this session. Please attach it.');
  const arg = { sid: x.id, name };
  return msg(s, 'agent', name + '\n' + files[name], [
    { label: 'Open ' + name, type: 'openFile', arg }, { label: 'Make artifact', type: 'fileArtifact', arg },
  ]);
}

function consultReply(s, x, q) {
  const ref = x.ref ? 'I used ' + x.ref + '. ' : '';
  if (/palette/i.test(q)) return msg(s, 'agent', ref + 'Check the contrast of small text against each background. Keep warning colours distinct from action buttons.');
  const dated = x.ref && x.messages.some(m => m.text.includes('20 January'));
  return msg(s, 'agent', x.agent + ' reviewed “' + q + '”. ' + ref +
    (dated ? 'The brief says 20 January. Use that date in the headline.' : 'I would confirm the release date and add a link to the launch page.'));
}

function answer(s, x, q) {
  const me = s.people[x.owner];
  const saved = saveKnowledge(s, x.owner, x.pid, q);
  if (saved) return saved;
  const pending = x.buildRequest;
  x.buildRequest = null;
  if (x.worker !== 'mac' && !x.sharedBot && !shareFor(s, x.id, other(x.owner))) {
    if (pending && /^(?:~?\/|use )/i.test(q)) return macBuild(s, x, pending, q.replace(/^use /i, ''));
    if (/^build\b.*\bon (this|my|the) mac\b/i.test(q)) {
      const folders = me.folders[x.pid] || [];
      return macBuild(s, x, q, folders.length === 1 ? folders[0] : null);
    }
  }
  if (/typo/i.test(q) && x.attachment?.body.includes('Lauch')) return msg(s, 'agent', 'In ' + x.attachment.name + ', change “Lauch” to “Launch”.');
  if (/brochure|convert.*folder|every.*pdf/i.test(q)) return msg(s, 'agent', (x.attachment ? 'I can see ' + x.attachment.name + '. ' : '') + 'I need the other brochures to convert them.');
  if (x.parent) return msg(s, 'agent', 'Build completed on This Mac in ' + x.folder + '. The simulator tests passed.');
  if (x.handoff) return consultReply(s, x, q);
  const bot = s.specialists.find(v => v.id === x.botId);
  if (bot && /^remember +/i.test(q)) {
    bot.memory = q.replace(/^remember (?:to )?/i, '');
    return msg(s, 'agent', 'I’ll remember to ' + bot.memory);
  }
  if (x.pid !== NONE && /\.txt|\.md|\.csv|\.html|create.*file|write.*file|draft.*brief/i.test(q)) return fileReply(s, x, q);
  if (/^remember /i.test(q) && !x.botId) {
    me.memory[x.pid] = q.slice(9);
    return msg(s, 'agent', 'Saved in your private project memory.');
  }
  if (/preference|remember/i.test(q) && !x.botId) return msg(s, 'agent', [me.globalMemory, me.memory[x.pid]].filter(Boolean).join('\n') || 'No preferences saved.');
  if (/shorter/i.test(q)) return msg(s, 'agent', x.project + ' launches on 20 January. Join us!');
  if (/three headlines/i.test(q)) return msg(s, 'agent', '1. Meet ' + x.project + '.\n2. Plan your next launch together.\n3. Your team, ready for launch day.');
  if (x.sharedBot && bot?.memory && /button|colou?r|landing page/i.test(q)) {
    return msg(s, 'agent', bot.memory + '\nI’ll use that choice on the landing page.');
  }
  const knowledge = access(s, x.owner, x.pid).proj?.knowledge;
  if (knowledge?.length && /^(what|which).*?(button|colou?r)/i.test(q)) return msg(s, 'agent', knowledge.at(-1));
  if (/^use .*buttons/i.test(q)) return msg(s, 'agent', 'I’ll use that color for the buttons in this session.');
  if (/headline|announce|launch/i.test(q)) return msg(s, 'agent', 'Meet ' + x.project + '.\nA new way to plan your next launch.\nJoin us on 20 January.');
  if (bot) {
    return msg(s, 'agent', (bot.memory || bot.instructions || 'Let’s check the brief.') + '\nI’d check the date, audience and call to action.');
  }
  return msg(s, 'agent', x.suggestion || me.memory[x.pid] || 'I can draft a launch announcement or create a brief.md file. What should it cover?');
}

function startReply(s, x, q) {
  x.busy = true;
  x.ticket = nextId(s, 'reply');
  later(s, 650, 'sessionReply', { sid: x.id, ticket: x.ticket, q });
}

function reportBack(s, x, text) {
  const me = s.people[x.owner];
  if (!isMember(s, x.owner, s.projects[x.pid]) || !workerAvailable(s, x.owner, x.worker)) return;
  const bot = botState(s, x.owner, x.pid);
  bot.coord.push(msg(s, 'agent', text, [sessionLink(x)], { name: x.agent }));
}

Object.assign(ACTIONS, {
  sessionSend(s, { who, sid }) {
    const loc = findSession(s, sid), x = loc?.sess, text = x?.draft?.trim();
    if (!text || x.moved || x.busy || x.owner !== who || !sessionAccess(s, who, loc).reach || ['approval','running'].includes(x.status)) return;
    if (x.pendingFile) {
      x.attachment = x.pendingFile;
      x.messages.push(msg(s, 'note', x.attachment.name + ' · ' + x.attachment.body));
      delete x.pendingFile;
    }
    x.messages.push(msg(s, 'me', text)); x.t = s.clock; x.draft = '';
    startReply(s, x, text);
  },
  sessionReply(s, p) {
    const loc = findSession(s, p.sid), x = loc?.sess;
    if (!x || !x.busy || p.ticket !== x.ticket) return;
    if (loc.worker && !loc.worker.online) { x.pendingReply = p; return; }
    if (!p.reply) {
      p.reply = answer(s, x, p.q);
      x.messages.push({ ...p.reply, text: '', acts: [], streaming: true });
    }
    const last = x.messages.find(m => m.id === p.reply.id);
    last.text = p.reply.text.slice(0, last.text.length + Math.max(12, Math.ceil(p.reply.text.length / 9)));
    if (last.text !== p.reply.text) return later(s, 180, 'sessionReply', p);
    x.t = s.clock; last.streaming = false; last.acts = p.reply.acts; x.busy = false;
    if (x.handoff) { x.handoff = false; reportBack(s, x, last.text); }
    if (x.parent) {
      const parent = findSession(s, x.parent);
      if (parent && sessionAccess(s, x.owner, parent).allowed && !shareFor(s, x.parent, other(x.owner))) {
        parent.sess.messages.push(msg(s, 'agent', last.text, [sessionLink(x)]));
      }
    }
  },
});
