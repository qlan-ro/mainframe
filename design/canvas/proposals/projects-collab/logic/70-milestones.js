const MILESTONES = [
  { id: 'start', label: '1 · Both local, signed out' },
  { id: 'signed', label: '2 · James signed in' },
  { id: 'invited', label: '3 · Invitation pending' },
  { id: 'joined', label: '4 · Olivia joined Fieldnotes' },
  { id: 'published', label: '5 · Artifacts published' },
  { id: 'workers', label: '6 · Workers ready' },
  { id: 'conflict', label: '7 · Offline drafts on both sides' },
];

function step(s, type, p) { s.clock += 1; ACTIONS[type](s, p); }

function msSignIn(s, who) {
  s.clock += 1;
  s.people[who].account = 'in';
  logCloud(s, nameOf(who) + ' signed in to Mainframe Cloud');
}

function msInvite(s) {
  step(s, 'inviteOpen', { who: 'james' });
  step(s, 'inviteConfirm', { who: 'james' });
}

function msJoin(s) {
  msSignIn(s, 'olivia');
  const inv = s.projects[FN].invites.find((i) => i.status === 'pending');
  step(s, 'inviteRespond', { who: 'olivia', id: inv.id, accept: true });
}

function msPublish(s, who, id, body, note) {
  step(s, 'draftStart', { who, id });
  s.people[who].drafts[id].body = body;
  step(s, 'publishOpen', { who, id });
  s.people[who].dialog.note = note;
  step(s, 'publishConfirm', { who });
}

function msPublished(s) {
  msPublish(s, 'olivia', 'brand-guide', TEXT.brand2, 'Added clay and logo spacing');
  s.people.james.ver = null;
  s.people.james.commentDraft = 'Clay works. Keep it for warnings only.';
  step(s, 'commentAdd', { who: 'james', id: 'brand-guide' });
  createArtifact(s, 'james', 'md');
  step(s, 'publishOpen', { who: 'james', id: 'launch-note' });
  s.people.james.dialog.folder = 'Launch';
  step(s, 'publishConfirm', { who: 'james' });
}

function msWorkers(s) {
  s.servers.push({ id: 'srv-build', host: 'build-01.fieldnotes.example', os: 'Ubuntu 24.04', owner: 'james', daemon: true });
  s.servers[0].daemon = true;
  const prov = () => [{ id: 'claude', label: 'Claude Code', state: 'ready' }, { id: 'codex', label: 'Codex', state: 'ready' }];
  s.workers.push({ id: 'w-proj', name: 'fieldnotes-build', kind: 'project', owner: 'james', server: 'build-01.fieldnotes.example', online: true, status: 'ready', sessions: [], providers: prov() });
  s.workers.push({ id: 'w-james', name: 'james-studio', kind: 'personal', owner: 'james', server: 'studio-box.lan', online: true, status: 'ready', sessions: [], providers: prov() });
  s.clock += 2;
  logCloud(s, 'Project worker fieldnotes-build and personal worker james-studio are ready');
}

function msConflict(s) {
  step(s, 'draftStart', { who: 'olivia', id: 'launch-note' });
  s.people.olivia.drafts['launch-note'].body = TEXT.launch.replace('- Shared tags', '- Shared tags\n- Printable field sheets');
  step(s, 'setOnline', { who: 'olivia', on: false });
  step(s, 'draftStart', { who: 'james', id: 'launch-note' });
  s.people.james.drafts['launch-note'].body = TEXT.launch.replace('20 January', '27 January');
}

function buildMilestone(id) {
  const s = seed();
  const order = MILESTONES.map((m) => m.id);
  const reach = order.indexOf(id);
  if (reach >= 1) msSignIn(s, 'james');
  if (reach >= 2) msInvite(s);
  if (reach >= 3) msJoin(s);
  if (reach >= 4) msPublished(s);
  if (reach >= 5) msWorkers(s);
  if (reach >= 6) msConflict(s);
  SIDES.forEach((who) => { const p = s.people[who]; p.toasts = []; p.dialog = null; p.ver = null; p.artTab = 'preview'; });
  landing(s, id);
  s.fx = [];
  return s;
}

function landing(s, id) {
  const d = s.people.james;
  const m = s.people.olivia;
  if (id === 'signed' || id === 'invited') { d.route = 'settings'; d.setTab = 'members'; m.route = 'mywork'; }
  if (id === 'joined') { d.route = 'project'; m.route = 'project'; }
  if (id === 'published') { d.route = 'project'; m.route = 'artifact'; m.art = 'brand-guide'; }
  if (id === 'workers') { d.route = 'new'; m.route = 'new'; }
  if (id === 'conflict') {
    d.route = 'artifact'; d.art = 'launch-note'; d.artTab = 'edit';
    m.route = 'artifact'; m.art = 'launch-note'; m.artTab = 'edit';
  }
}
