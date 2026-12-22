function privateMemory(me, project) {
  const value = project ? me.memory[project.id] : me.globalMemory;
  form(me, 'Private memory', 'Only you can see this. Clear the field and save to forget it.',
    [fieldDef(project?.name || 'Across my projects', value)], 'Save', text => {
      if (project) me.memory[project.id] = text;
      else me.globalMemory = text;
    });
}

ACTIONS.projectMemory = (s, { who }) => {
  const project = access(s, who).proj;
  if (project) privateMemory(s.people[who], project);
};

function removeTodos(me, matches) {
  const removed = new Set(me.todos.filter(matches).map(t => t.id));
  me.todos = me.todos.filter(t => !removed.has(t.id));
  const panel = me.panel;
  if (!panel?.fields.some(f => removed.has(f.todoId))) return;
  panel.fields = panel.fields.filter(f => !removed.has(f.todoId));
  if (!panel.fields.length) me.panel = null;
}

function planToday(me) {
  const fields = me.todos.map(t => ({ ...fieldDef(t.text, t.plan, null, true), todoId: t.id }));
  form(me, 'Today', 'Your notes and subtasks stay private.', fields, 'Save', () => {
    const notes = new Map(me.panel.fields.map(f => [f.todoId, f.value.trim()]));
    for (const todo of me.todos) {
      if (notes.has(todo.id)) todo.plan = notes.get(todo.id);
    }
  });
}

function workOptions(s, who) {
  const me = s.people[who];
  const items = [button('Memory', () => privateMemory(me))];
  if (!s.later) return items;
  items.push(button(me.tracker ? 'Disconnect ' + me.tracker : 'Connect tracker · after first release', () => {
    if (me.tracker) {
      me.tracker = '';
      removeTodos(me, t => t.external);
    } else form(me, 'Personal tracker', 'A simulated read-only connection for this account.', [
      fieldDef('Source', 'Linear', ['Linear', 'Jira', 'Azure DevOps']),
    ], 'Connect', source => { me.tracker = source; });
  }));
  if (me.tracker) items.push(button('WEB-45 · Update launch page', () => form(me, me.tracker + ' · WEB-45', 'Update launch page · assigned to you · read-only',
    [], 'Add to Today', () => {
      if (!me.todos.some(t => t.external)) me.todos.push({ external: true, id: nextId(s, 'todo'), text: 'WEB-45 · Update launch page', project: me.tracker });
    })));
  if (me.todos.length) items.push(button('Plan Today · after first release', () => planToday(me)));
  return items;
}

function roundtable(s, who, pid) {
  const me = s.people[who], bots = visibleBots(s, who, pid).filter(bot => !bot.shared && bot.worker === 'mac').slice(0, 2);
  if (bots.length !== 2) return toast(s, who, 'Choose two private bots on This Mac.');
  form(me, 'Invite ' + bots.map(b => b.name).join(' and '), 'After first release · private discussion on This Mac',
    [fieldDef('Question', 'How should we open the launch page?')], 'Ask both', q => {
      if (!q) return 'Enter a question.';
      const id = nextId(s, 's');
      me.sessions.unshift({ id, pid, owner: who, project: s.projects[pid].name, title: q, worker: 'mac', kind: 'direct', status: 'idle',
        t: s.clock, draft: '', messages: [msg(s, 'me', q),
          msg(s, 'agent', 'Lead with the product demo. Show the palette in context.', [], { name: bots[0].name }),
          msg(s, 'agent', 'Use a single headline first. Put the demo below it.', [], { name: bots[1].name }),
          msg(s, 'agent', 'Both approaches use the demo. Which should come first, the demo or the headline?', [], { name: s.projects[pid].bot.name })] });
      go(s, who, 'session', pid, { sid: id });
    });
}
