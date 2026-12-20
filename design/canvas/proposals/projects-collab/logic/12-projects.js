const NONE = 'solo';

function prepare(s, empty = false) {
  if (empty) s.projects = {};
  s.specialists = [];
  s.projects[NONE] = seedProject({ id: NONE, name: 'No project', letter: '·', owner: '', bot: { name: 'Assistant' },
    tasks: [], artifacts: [], activity: [] });
  for (const who of SIDES) {
    const me = s.people[who];
    Object.assign(me, { pocket: { open: false, key: '', disabled: [], drafts: {} }, hidden: [], groups: {}, filters: {}, folded: {}, memory: {}, folders: {}, files: {}, personal: {} });
    if (empty) Object.assign(me, { fresh: { prompt: '', worker: 'mac', unpicked: true }, pid: NONE, sid: '', route: 'new', tabs: [], sessions: [], priv: [], todos: [], asst: [], bots: {}, coord: [] });
    for (const x of me.sessions) x.pid = allProjects(s).find(p => p.name === x.project)?.id || NONE;
  }
  if (!empty) s.specialists.push({ name: 'Iris', pid: FN, id: 'iris', owner: 'james', worker: 'mac', instructions: 'Check the palette and contrast.', skills: 'Design' });
  return s;
}

function form(me, title, intro, fields, submit, apply, scope = ['account', 'mywork'].includes(me.route) ? [] : [me.pid]) {
  me.dialog = null;
  me.panel = { projects: scope, title, intro, fields, submit, apply, error: '' };
}

function fieldDef(label, value = '', options, multiline = false) {
  return { label, value, options, multiline };
}

function formView(me, b) {
  const panel = me.panel;
  if (!panel) return { open: false };
  return {
    ...panel, open: true, cancel: b.on('cancelForm'), ok: b.on('applyForm'), hasError: !!panel.error,
    fields: panel.fields.map(f => ({
      ...f, set: b.val('editForm', { field: f }), pick: !!f.options, plain: !f.options && !f.multiline,
      options: f.options?.map(v => typeof v === 'string' ? { label: v, value: v } : v),
    })),
  };
}

function button(label, run, primary = false) {
  return { label, run, cls: primary ? 'btn btn-small btn-primary' : 'btn btn-small' };
}

function go(s, who, route, pid, more) {
  ACTIONS.nav(s, { who, route, pid, ...more });
}

function createProject(s, who, name, folder) {
  const me = s.people[who];
  if (!name || name === 'No project') return 'Enter a project name.';
  if (allProjects(s).some(p => isMember(s, who, p) && p.name === name)) return 'Choose another project name.';
  const id = nextId(s, 'project');
  s.projects[id] = seedProject({ id, owner: who, name, slug: id, letter: name[0].toUpperCase(), artifacts: [], activity: [], tasks: [],
    bot: { name: 'Atlas', instructions: 'Coordinate work on ' + name + '.' } });
  me.folders[id] = folder ? [folder] : [];
  botState(s, who, id).coord.push(botHello(s.projects[id], who));
  go(s, who, 'project', id);
}

function projectOptions(s, who) {
  return allProjects(s).filter(p => p.id !== NONE && access(s, who, p.id).proj);
}

function newChat(s, who, pid, bot) {
  const me = s.people[who];
  me.prompts ||= {};
  const key = pid + '/' + (bot?.id || '');
  const previous = me.prompts[key];
  if (!previous?.prompt && !previous?.attachment) me.prompts[key] = { prompt: '', worker: bot?.worker || 'mac', botId: bot?.id };
  me.fresh = me.prompts[key];
  go(s, who, 'new', pid);
}

Object.assign(ACTIONS, {
  editForm(s, { who, field, value }) {
    if (s.people[who].panel?.fields.includes(field)) field.value = value;
  },
  cancelForm(s, { who }) { s.people[who].panel = null; },
  applyForm(s, { who }) {
    const me = s.people[who], panel = me.panel;
    if (!panel) return;
    const err = panel.apply(...panel.fields.map(f => f.value.trim()));
    if (err) panel.error = err;
    else if (me.panel === panel) me.panel = null;
  },
  addProject(s, { who }) {
    form(s.people[who], 'Add project', 'Start locally with Atlas as your coordinator. You can invite people later.',
      [fieldDef('Project name'), fieldDef('Folder or repository (optional)')], 'Create', (name, folder) => createProject(s, who, name, folder), []);
  },
  newChat(s, { who, pid }) {
    if (pid) return newChat(s, who, pid);
    s.people[who].fresh = { prompt: '', worker: 'mac', unpicked: true };
    go(s, who, 'new', NONE);
  },
  chooseProject(s, { who, value }) {
    if (value !== NONE && !projectOptions(s, who).some(p => p.id === value)) return;
    newChat(s, who, value);
  },
  projectFilter(s, { who }) {
    const me = s.people[who], projects = projectOptions(s, who);
    form(me, 'Show projects', 'Hidden projects keep their open tabs and drafts.',
      projects.map(x => fieldDef(x.name, me.hidden.includes(x.id) ? 'Hide' : 'Show', ['Show', 'Hide'])), 'Apply', (...choices) => {
        me.hidden = projects.filter((x, i) => choices[i] === 'Hide').map(x => x.id);
      }, projects.map(x => x.id));
  },
  sessionFilter(s, { who, pid }) {
    const me = s.people[who];
    form(me, 'Sessions in ' + s.projects[pid].name, 'These settings apply only to this project.', [
      fieldDef('Group by', me.groups[pid] || 'Recent', ['Recent', 'Status']),
      fieldDef('Show', me.filters[pid] || 'All', ['All', 'Running', 'Needs you', 'Shared with me'])], 'Apply',
    (group, filter) => { me.groups[pid] = group; me.filters[pid] = filter; }, [pid]);
  },
  fold(s, { who, id }) { const m = s.people[who]; m.folded[id] = !m.folded[id]; },
  folders(s, { who }) {
    const me = s.people[who], pid = me.pid;
    form(me, 'Project folders', 'One folder or Git repository per line on this Mac. Removing a link leaves files in place.',
      [fieldDef('Folders on this Mac', (me.folders[pid] || []).join('\n'), null, true)], 'Save',
      text => { me.folders[pid] = [...new Set(text.split('\n').map(v => v.trim()).filter(Boolean))]; });
  },
  addTask(s, { who }) {
    const me = s.people[who], pj = s.projects[me.pid];
    form(me, 'New issue', 'Visible to members of ' + pj.name, [fieldDef('Title')], 'Create issue', text => {
      if (!text) return 'Enter a title.';
      if (!access(s, who, pj.id).live) return 'Reconnect to submit. Your draft is still here.';
      const issue = task(nextId(s, 'T-'), text, 'To do', '');
      pj.tasks.unshift(issue);
      me.taskOpen = issue.id;
      activity(s, who, 'created ' + issue.id, pj);
    });
  },
});
