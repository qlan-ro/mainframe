const MODELS = [
  { provider: 'Claude Code', name: 'Opus 4.6' }, { provider: 'Claude Code', name: 'Sonnet 4.6' },
  { provider: 'Claude Code', name: 'Haiku 4.5' }, { provider: 'Codex', name: 'GPT-6.3-Astra' },
  { provider: 'Codex', name: 'GPT-5.5' },
];

function composeTarget(s, me) {
  if (me.pocket.open) return phoneState(s, me.id).current?.config;
  if (me.route === 'new') return me.fresh;
  if (me.route === 'session') return findSession(s, me.sid)?.sess;
  if (me.route === 'mywork') return me.assistantConfig ||= {};
  if (me.route === 'project') return botState(s, me.id, me.pid);
}

function composerOptions(s, who, b) {
  const me = s.people[who], x = composeTarget(s, me) || {};
  const provider = x.model || 'Claude Code', effort = x.effort || 'High', permission = x.permission || 'Interactive';
  const name = x.modelName || (provider === 'Codex' ? 'GPT-6.3-Astra' : 'Sonnet 4.6');
  const stopping = me.route === 'session' && !x.draft && !x.pendingFile && (x.busy || x.status === 'running');
  const file = me.pocket.open ? me.pocket.files?.[me.pocket.key] : me.route === 'new' ? x.attachment : x.pendingFile;
  const menu = me.menu, shown = me.providerTab || provider, query = me.modelQuery || '';
  const count = (x.messages || x.coord || me.asst || []).length;
  const percent = !me.pocket.open && me.route === 'new' ? 0 : Math.min(count * 3, 92);
  const open = kind => b.on('composerMenu', { kind });
  const choose = (field, value) => b.on('choice', { field, value });
  const models = MODELS.filter(m => query ? m.name.toLowerCase().includes(query.toLowerCase()) : m.provider === shown);
  return {
    canAttach: !x.sharedBot, fileMenu: menu === 'file' && !x.sharedBot, toggleFile: open('file'),
    examples: ['brief.md', 'palette.txt'].map(name => ({ name, choose: b.on('phoneAttach', { name }) })),
    percent, arc: percent + ' 100', name, permission, effort, query, shown, attached: file?.name, hasFile: !!file,
    host: provider, context: percent + '%', contextLabel: 'Context ' + percent + '% used',
    contextOpen: menu === 'context', toggleContext: open('context'),
    close: open(''), overlay: !!menu, modelOpen: menu === 'model', permissionsOpen: menu === 'permissions',
    toggleModel: open('model'), togglePermissions: open('permissions'), filter: b.val('modelQuery'),
    permissionCls: 'quiet permission' + (permission.startsWith('Auto') && permission !== 'Auto-Edits' ? ' warn' : ''),
    permissions: ['Interactive','Auto-Edits','Auto'].map(label => ({ label, selected: permission === label, set: choose('permission', label) })),
    efforts: ['Low','Medium','High'].map(label => ({ label, selected: effort === label, set: choose('effort', label) })),
    noModels: !models.length, models: models.map(m => ({ ...m, selected: name === m.name, set: choose('modelName', m) })),
    claude: choose('tab', 'Claude Code'), codex: choose('tab', 'Codex'), isClaude: shown === 'Claude Code', isCodex: shown === 'Codex',
    add: b.on('composeFile'), remove: b.on('removeFile'), stop: b.on('haltReply'),
    stopping, sending: !stopping,
  };
}

Object.assign(ACTIONS, {
  composerMenu(s, { who, kind }) {
    const me = s.people[who];
    if (kind === 'file' && me.pocket.open && phoneState(s, who).current?.shared) return;
    me.menu = me.menu === kind ? '' : kind;
    me.providerTab = ''; me.modelQuery = '';
  },
  modelQuery(s, { who, value }) { s.people[who].modelQuery = value; },
  choice(s, { who, field, value }) {
    const me = s.people[who], x = composeTarget(s, me);
    if (!x) return;
    if (field === 'tab') { me.providerTab = value; me.modelQuery = ''; return; }
    if (field === 'modelName') {
      x.modelName = value.name; x.model = value.provider; me.providerTab = x.model; me.modelQuery = '';
    } else x[field] = value;
    if (field === 'permission') me.menu = '';
  },
  haltReply(s, { who }) {
    const me = s.people[who], loc = findSession(s, me.sid);
    if (!loc || !sessionAccess(s, who, loc).reach) return;
    sessionOptions(s, who, loc, sessionAccess(s, who, loc), []).find(a => a.label === 'Stop')?.run();
  },
  composeFile(s, { who }) {
    const me = s.people[who], x = composeTarget(s, me);
    if (x?.sharedBot || s.specialists.find(v => v.id === x?.botId)?.shared)
      return toast(s, who, 'Use a private session for file attachments.');
    if (me.route === 'new') return ACTIONS.attachFile(s, { who });
    form(me, 'Attach a file', 'Choose a name and example contents for this simulation.', [
      fieldDef('File name', 'brief.md'), fieldDef('Text', 'Launch on 20 January.', null, true),
    ], 'Attach', (name, body) => {
      if (!name || !body) return 'Enter a file name and its text.';
      x.pendingFile = { name, body };
    });
  },
  phoneAttach(s, { who, name }) {
    const { current, phone } = phoneState(s, who);
    if (!phone.open || !current?.host?.connected || current.readOnly || current.shared) return;
    phone.files ||= {};
    phone.files[phone.key] = { name, body: name === 'brief.md' ? 'Launch on 20 January.' : 'Moss, navy and white.' };
    s.people[who].menu = '';
  },
  removeFile(s, { who }) {
    const me = s.people[who];
    if (me.pocket.open) { delete me.pocket.files[me.pocket.key]; return; }
    delete composeTarget(s, me)[me.route === 'new' ? 'attachment' : 'pendingFile']; },
});

function welcomeRows(s, who, b) {
  const me = s.people[who], pj = access(s, who).proj;
  if (me.fresh.unpicked || me.fresh.botId || !pj) return {};
  const recent = allSessions(s).filter(loc => loc.sess.pid === pj.id && sessionAccess(s, who, loc).allowed)
    .sort((a, z) => z.sess.t - a.sess.t).slice(0, 3).map(loc => listEntry(s, who, b, loc));
  const tasks = pj.tasks.filter(t => t.status !== 'Done').slice(0, 3).map(t => ({
    id: t.id, title: t.title, start: b.on('startTask', { id: t.id }),
  }));
  return { projectName: pj.name, recent, tasks, hasRecent: !!recent.length, hasTasks: !!tasks.length };
}

ACTIONS.startTask = (s, { who, id }) => {
  const me = s.people[who], task = access(s, who).proj?.tasks.find(t => t.id === id);
  if (task) me.fresh.prompt = [me.fresh.prompt, task.id + ' · ' + task.title].filter(Boolean).join('\n');
};
