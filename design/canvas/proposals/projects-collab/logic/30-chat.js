function msg(s, who, text, acts, extra) {
  return Object.assign({ id: nextId(s, 'm'), who, t: s.clock, text, acts: acts || [] }, extra || {});
}

function brandAnswer(s, who) {
  const proj = access(s, who, FN).proj;
  const a = findShared(proj, 'brand-guide');
  if (!a) return msg(s, 'agent', 'I can’t find shared brand assets that you can open.');
  const v = latest(a);
  const text = 'The brand guide is in Shared › Brand. The latest is v' + v.n + ', published by ' + nameOf(v.by) + ' at ' + hhmm(v.t) + '. Decision D-3 says moss green is the action colour.';
  return msg(s, 'agent', text, [
    { label: 'Open v' + v.n, type: 'nav', arg: { route: 'artifact', art: 'brand-guide', ver: v.n } },
    { label: 'Branch into a session', type: 'branch', arg: {} },
  ]);
}

function createArtifact(s, who, kind) {
  const me = s.people[who];
  const id = kind === 'html' ? 'plans-page' : 'launch-note';
  const title = kind === 'html' ? 'Plans page prototype' : 'Launch note';
  const exists = me.priv.find((a) => a.id === id) || findShared(s.projects[FN], id);
  if (!exists) me.priv.push({ id, title, kind, project: FN, body: kind === 'html' ? TEXT.pricing : TEXT.launch, t: s.clock });
  const files = kind === 'html' ? ' It has 3 files: index.html, styles.css and logo.svg.' : '';
  return msg(s, 'agent', (exists ? title + ' already exists.' : 'I created ' + title + ' as a private draft. Only you can see it until you publish it.') + files, [
    { label: 'Open ' + title, type: 'nav', arg: { route: 'artifact', art: id } },
  ]);
}

function publishAnswer(s, who) {
  const me = s.people[who];
  const target = me.priv[me.priv.length - 1] || Object.keys(me.drafts).map((id) => ({ id }))[0];
  if (!target) return msg(s, 'agent', 'You have no private drafts to publish.');
  return msg(s, 'agent', 'I don’t publish on my own. Check the artifact, folder and changes, then confirm.', [
    { label: 'Review and publish', type: 'publishOpen', arg: { id: target.id } },
  ]);
}

function summaryAnswer(s, who) {
  const proj = access(s, who, FN).proj;
  const open = proj.tasks.filter((t) => t.status !== 'Done');
  const mine = open.filter((t) => t.assignee === who).map((t) => t.id).join(', ') || 'none';
  return msg(s, 'agent', open.length + ' shared tasks are open. Yours: ' + mine + '. The next decision date is the 20 January launch (D-5).', [
    { label: 'Open tasks', type: 'nav', arg: { route: 'tasks' } },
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
    return msg(s, 'agent', open.length + ' ' + proj.name + ' tasks are open before ' + proj.bot.due + '. Yours: ' + mine + '.', [
      { label: 'Open tasks', type: 'nav', arg: { route: 'tasks', pid } },
    ]);
  }
  return msg(s, 'agent', 'Simulated reply. I answer from the ' + proj.name + ' tasks, decisions and published artifacts you can open.');
}

function botState(s, who, pid) { const me = s.people[who]; return pid === FN ? me : me.bots[pid]; }

function coordAnswer(s, who, q, pid) {
  if (pid !== FN) return botAnswer(s, who, q, pid);
  const t = q.toLowerCase();
  if (/brand|asset|logo|colou?r/.test(t) && !/review|iris/.test(t)) return brandAnswer(s, who);
  if (/prototype|plans page|pricing|html/.test(t)) return createArtifact(s, who, 'html');
  if (/publish/.test(t)) return publishAnswer(s, who);
  if (/launch note|draft|write/.test(t)) return createArtifact(s, who, 'md');
  if (/review|iris|specialist|palette/.test(t)) return specialistOffer(s, who);
  if (/task|status|next|summar|week/.test(t)) return summaryAnswer(s, who);
  return msg(s, 'agent', 'Simulated reply. I answer from the Fieldnotes tasks, decisions and published artifacts you can open.');
}

function branchReply(text) {
  if (/logo|spacing|space/i.test(text)) return 'Keep 16 px clear space around the logo on every side. In the launch page header that means 16 px above and below the mark.';
  if (/green|colou?r|button|palette/i.test(text)) return 'For the launch page, use moss green only on the primary button. Clay stays for warnings, per D-3.';
  return 'Simulated reply. I answer from the brand guide and the decisions you can open.';
}

function specialistOffer(s, who) {
  const mode = s.people[who].delegation;
  if (mode === 'manual') {
    return msg(s, 'agent', 'Iris, the shared design specialist, is set to Manual for you. Nothing starts until you hand off.', [
      { label: 'Hand off to Iris', type: 'specialistRun', arg: {} },
    ]);
  }
  if (mode === 'auto') {
    const m = msg(s, 'agent', 'Iris is set to Automatic for you, so I started a palette review on This Mac within your permissions.');
    later(s, 10, 'specialistRun', { who, mid: m.id });
    return m;
  }
  return msg(s, 'agent', 'I can ask Iris, the shared design specialist, to review the palette against D-3. Ask first is on, so nothing starts until you approve.', [
    { label: 'Approve', type: 'specialistRun', arg: {}, kind: 'primary' },
    { label: 'Decline', type: 'specialistDecline', arg: {} },
  ]);
}

Object.assign(ACTIONS, {
  coordInput(s, p) { botState(s, p.who, s.people[p.who].pid).coordDraft = p.value; },
  coordSend(s, p) {
    const me = s.people[p.who];
    const pid = me.pid;
    const bot = botState(s, p.who, pid);
    const text = (p.text || bot.coordDraft).trim();
    if (!text || !me.online) return;
    bot.coord.push(msg(s, 'me', text));
    bot.coordDraft = '';
    bot.coordBusy = true;
    later(s, 900, 'coordReply', { who: p.who, q: text, pid });
  },
  coordReply(s, p) {
    const pid = p.pid || FN;
    const bot = botState(s, p.who, pid);
    bot.coordBusy = false;
    if (!access(s, p.who, pid).proj) return;
    bot.coord.push(coordAnswer(s, p.who, p.q, pid));
  },
  branch(s, p) {
    const me = s.people[p.who];
    const i = me.coord.findIndex((m) => m.id === p.mid);
    const answer = me.coord[i];
    const question = me.coord.slice(0, i).reverse().find((m) => m.who === 'me');
    const sid = nextId(s, 's');
    me.sessions.unshift({
      id: sid, title: 'Brand assets', kind: 'branch', owner: p.who, worker: 'mac', status: 'idle', steps: [], draft: '', t: s.clock,
      messages: [
        msg(s, 'note', 'Branched from ' + nameOf(p.who) + '’s Project Home conversation. Only this question and answer were copied.'),
        msg(s, 'me', question ? question.text : 'Where are the brand assets?'),
        msg(s, 'agent', answer.text),
      ],
    });
    answer.acts = answer.acts.filter((a) => a.type !== 'branch').concat([{ label: 'Open branch · Brand assets', type: 'nav', arg: { route: 'session', sid } }]);
    me.route = 'session';
    me.sid = sid;
  },
  sessionInput(s, p) { const loc = findSession(s, p.sid); if (loc && loc.sess.owner === p.who) loc.sess.draft = p.value; },
  sessionSend(s, p) {
    const loc = findSession(s, p.sid);
    if (!loc || loc.sess.owner !== p.who || !loc.sess.draft.trim() || !hostReachable(s, p.who, loc)) return;
    loc.sess.messages.push(msg(s, 'me', loc.sess.draft.trim()));
    loc.sess.draft = '';
    loc.sess.t = s.clock;
    loc.sess.busy = true;
    later(s, 900, 'sessionReply', { sid: p.sid });
  },
  sessionReply(s, p) {
    const loc = findSession(s, p.sid);
    if (!loc) return;
    const x = loc.sess;
    x.busy = false;
    const where = loc.worker ? loc.worker.name : 'This Mac';
    const asked = (x.messages.filter((m) => m.who === 'me').pop() || { text: '' }).text;
    const replies = {
      branch: branchReply(asked),
      fork: 'Simulated reply from your own provider. This fork no longer follows the original session.',
      direct: x.suggestion || 'Ran on ' + where + ' in the ' + (x.project || 'Fieldnotes') + ' checkout. 214 tests passed. Nothing else changed.',
    };
    x.messages.push(msg(s, 'agent', replies[x.kind] || replies.direct));
  },
  specialistRun(s, p) {
    const me = s.people[p.who];
    const m = me.coord.find((x) => x.id === p.mid);
    const sid = nextId(s, 's');
    const v = findShared(access(s, p.who, FN).proj, 'brand-guide');
    me.sessions.unshift({
      id: sid, title: 'Iris · palette review', kind: 'specialist', owner: p.who, worker: 'mac', status: 'running', draft: '', t: s.clock,
      run: { id: 'r-' + s.seq, attempt: 1 }, messages: [msg(s, 'note', 'Started by Atlas after your approval. Iris reads only the brand guide.')],
      steps: [{ label: 'Read Brand guide v' + (v ? latest(v).n : 1), state: 'todo' }, { label: 'Check contrast for 3 colours', state: 'todo' }, { label: 'Write review notes', state: 'todo' }],
    });
    if (m) { m.acts = [{ label: 'Open Iris session', type: 'nav', arg: { route: 'session', sid } }]; m.note = 'Approved · Iris is working on This Mac'; }
    later(s, 800, 'runTick', { sid });
  },
  specialistDecline(s, p) {
    const m = s.people[p.who].coord.find((x) => x.id === p.mid);
    if (m) { m.acts = []; m.note = 'Declined · no work started'; }
  },
  setDelegation(s, p) { s.people[p.who].delegation = p.value; },

  asstInput(s, p) { s.people[p.who].asstDraft = p.value; },
  asstSend(s, p) {
    const me = s.people[p.who];
    const text = (p.text || me.asstDraft).trim();
    if (!text || !me.online) return;
    me.asst.push(msg(s, 'me', text));
    me.asstDraft = '';
    me.asstBusy = true;
    later(s, 900, 'asstReply', { who: p.who, q: text });
  },
  asstReply(s, p) {
    const me = s.people[p.who];
    me.asstBusy = false;
    const t = p.q.toLowerCase();
    if (/fieldnotes|launch/.test(t)) { asstHandoff(s, p.who); return; }
    const open = me.todos.filter((x) => !x.done).length;
    const text = /plan|day|today/.test(t)
      ? 'You have ' + plural(open, 'open item', 'open items') + ' today. I suggest the printer reply first, then the work linked to your projects.'
      : 'Simulated reply. I can plan your day or ask a project coordinator a question for you.';
    me.asst.push(msg(s, 'agent', text));
  },
});

function asstHandoff(s, who) {
  const me = s.people[who];
  if (!access(s, who, FN).proj) {
    me.asst.push(msg(s, 'agent', 'You are not a member of a Fieldnotes project, so I didn’t ask anyone. Nothing was shared.'));
    return;
  }
  me.asst.push(msg(s, 'note', 'Asked Atlas in Fieldnotes. Only your question was sent. The rest of this conversation stays private.'));
  me.asst.push(msg(s, 'agent', 'Atlas says: launch is on 20 January (decision D-5).', [
    { label: 'Continue in Fieldnotes', type: 'nav', arg: { route: 'project', pid: FN } },
  ]));
}
