function canUse(s, who, worker) {
  if (!worker || worker.retired) return false;
  if (worker.kind === 'personal') return worker.owner === who;
  return isMember(s, who, s.projects[worker.pid]) && !worker.denied?.includes(who);
}

function visibleBots(s, who, pid) {
  return s.specialists.filter(bot => (bot.pid === pid || (bot.personal && pid !== NONE)) &&
    (bot.shared ? canUse(s, who, s.workers.find(w => bot.worker === w.id)) : bot.owner === who));
}

function makeBot(s, who, pid, template = {}) {
  const me = s.people[who], pj = s.projects[pid];
  const options = [{ label: 'Private · This Mac', value: 'mac' }];
  for (const w of s.workers.filter(w => canUse(s, who, w) && w.status === 'ready')) {
    if (w.kind === 'project' && (pj.owner !== who || w.pid !== pid)) continue;
    options.push({ label: (w.kind === 'project' ? 'Shared' : 'Private') + ' · ' + w.name, value: w.id });
  }
  if (me.defaultWorker && !options.some(o => o.value === me.defaultWorker)) {
    options.push({ label: homeLabel(s, me.defaultWorker) + ' · unavailable', value: me.defaultWorker });
  }
  form(me, 'New bot', 'A private bot keeps your history to yourself. A shared bot shares its conversations, files and memory with everyone who can use its project worker.', [
    fieldDef('Name', template.name || ''), fieldDef('Instructions', template.instructions || '', null, true),
    fieldDef('Skills', template.skills || ''), fieldDef('Visibility and home worker', me.defaultWorker || 'mac', options),
    fieldDef('Available in', 'This project', ['This project', 'All my projects']),
  ], 'Create bot', (name, instructions, skills, worker, scope) => {
    const w = s.workers.find(v => v.id === worker), shared = w?.kind === 'project', personal = scope === 'All my projects';
    if (!name || name.includes('@')) return 'Give the bot a name without @.';
    if (!access(s, who, pid).live || (worker !== 'mac' && (!canUse(s, who, w) || !w.online))) return 'Reconnect before creating this bot.';
    if (personal && shared) return 'Shared bots belong to one project.';
    if (name === pj.bot.name || visibleBots(s, who, pid).some(v => v.name === name)) return 'That name is taken. Try a different one.';
    s.specialists.push({ id: nextId(s, 'bot'), owner: who, pid, name, shared, personal, worker, instructions, skills });
    go(s, who, 'project', pid);
    toast(s, who, name + ' is ready under Bots.');
  }, [pid]);
}

function botOptions(s, who, pj) {
  const me = s.people[who], pid = pj.id;
  const actions = [];
  actions.push(button('My instructions', () => form(me, 'My instructions', 'Only your coordinator sees these preferences. Project requirements still apply.',
    [fieldDef('Preferences', me.personal[pid] || '', null, true)], 'Save', v => { me.personal[pid] = v; })));
  actions.push(button('New bot', () => makeBot(s, who, pid), true));
  for (const bot of visibleBots(s, who, pid).filter(v => !v.shared)) actions.push(button('Share ' + bot.name + ' template', () => {
    form(me, 'Share template', bot.name + '\n' + bot.instructions + '\nSkills · ' + (bot.skills || 'None') + '\nOnly these settings will be shared.',
      [], 'Share template', () => {
        if (!access(s, who, pid).live) return 'Reconnect to share.';
        (pj.templates ||= {})[bot.id] = { name: bot.name, instructions: bot.instructions, skills: bot.skills };
      });
  }));
  if (s.later) actions.push(button('Automatic jobs left · ' + (me.left || 0), () => configureAllowance(me)));
  return actions;
}

function configureAllowance(me) {
  const account = nameOf(me.id), limits = ['1', '2', '3'];
  form(me, 'Automatic delegation · after first release',
    'Choose how many private jobs the coordinator can start across your workers before asking again.', [
      fieldDef('Jobs', '2', limits),
      fieldDef('Who pays', '', [{ label: 'Choose an account', value: '' }, { label: account + ' · personal provider account', value: account }]),
    ], 'Apply', (jobs, payer) => {
      if (payer !== account) return 'Choose who pays for these jobs.';
      if (!limits.includes(jobs)) return 'Choose a limit of 1 to 3 jobs.';
      me.left = Number(jobs);
      me.payer = payer;
      me.delegation = 'auto';
    });
}

ACTIONS.setDelegation = (s, { who, value }) => {
  const me = s.people[who];
  if (value === 'auto' && s.later) configureAllowance(me);
  if (value === 'ask' || value === 'manual') me.delegation = value;
};

Object.assign(ACTIONS, {
  projectInstructions(s, { who, pid }) {
    const me = s.people[who], { proj, live } = access(s, who, pid);
    if (!proj) return;
    if (proj.owner !== who || !live) {
      const note = live ? 'Only the project owner can edit these instructions.' : 'Offline. Showing the last synced instructions.';
      form(me, 'Project instructions', note + '\n\n' + (proj.bot.instructions || 'No instructions yet.'), [], 'Done', () => {});
      return;
    }
    const intro = proj.cloud ? 'These instructions apply to every member’s coordinator starting with the next message.'
      : 'Your coordinator will use these instructions starting with your next message.';
    form(me, 'Project instructions', intro, [fieldDef('Coordinator instructions', proj.bot.instructions, null, true)], 'Save', text => {
      const current = access(s, who, pid);
      if (!current.live) return 'Reconnect before saving.';
      if (current.proj.owner !== who) return 'Only the project owner can edit these instructions.';
      const old = current.proj.bot.instructions;
      if (text === old) return;
      current.proj.bot.instructions = text;
      for (const member of current.proj.members) {
        const thread = botState(s, member, pid);
        const notice = msg(s, 'agent', nameOf(who) + ' updated the coordinator instructions.', [
          { label: 'View changes', type: 'showChanges', arg: { old, text } }]);
        if (s.people[member].online) thread.coord.push(notice);
        else (thread.notices ||= []).push(notice);
      }
    });
  },
  botForm(s, { who, pid }) { makeBot(s, who, pid); },
  openBot(s, { who, bot, pid }) {
    const direct = allSessions(s).find(({ sess }) => sess.kind === 'direct' && sess.pid === pid &&
      sess.owner === who && sess.botId === bot.id);
    if (direct) go(s, who, 'session', pid, { sid: direct.sess.id });
    else newChat(s, who, pid, bot);
  },
  showChanges(s, { who, old, text }) {
    form(s.people[who], 'Coordinator instructions', 'Previous\n' + old + '\n\nCurrent\n' + text, [], 'Done', () => {});
  },
  branch(s, { who, mid }) {
    const me = s.people[who], pid = me.pid, thread = botState(s, who, pid);
    const i = thread.coord.findIndex(m => m.id === mid), answer = thread.coord[i];
    const question = thread.coord.slice(0, i).reverse().find(m => m.who === 'me');
    if (!answer || !question) return;
    form(me, 'Branch into a session', 'Start with this question and reply. Home stays private.',
      [fieldDef('Session title', 'Launch copy')], 'Create branch', title => {
        if (!title) return 'Enter a title.';
        const sid = nextId(s, 's');
        const worker = botHome(me, thread);
        if (!workerAvailable(s, who, worker)) return 'Reconnect to the coordinator’s worker before branching.';
        const host = worker === 'mac' ? me : s.workers.find(w => w.id === worker);
        host.sessions.unshift({ id: sid, pid, title, kind: 'branch', project: s.projects[pid].name, owner: who, worker,
          agent: s.projects[pid].bot.name, status: 'idle', steps: [], draft: '', t: s.clock,
          messages: [msg(s, 'me', question.text), msg(s, 'agent', answer.text)] });
        (answer.forks ||= []).push({ sid, title });
        go(s, who, 'session', pid, { sid });
      });
  },
});
