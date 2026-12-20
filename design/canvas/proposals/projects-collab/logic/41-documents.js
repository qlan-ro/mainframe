function sessionFiles(s, x) {
  const me = s.people[x.owner];
  const storage = x.sharedBot ? s.specialists.find(bot => bot.id === x.botId) : me;
  const key = x.sharedBot ? 'common' : folderKey(me, x);
  return (storage.files ||= {})[key] ||= {};
}

function quarantine(me, pj) {
  if (me.dialog?.pid === pj.id) me.dialog = null;
  if (me.panel?.projects.includes(pj.id)) me.panel = null;
  const thread = pj.id === FN ? me : me.bots[pj.id];
  if (thread?.ref?.shared) thread.ref = null;
  for (const offer of thread?.coord || []) {
    if (!offer.task) continue;
    delete offer.task;
    offer.acts = [];
    offer.note = 'Access ended. No work started.';
  }
  for (const [id, draft] of Object.entries(me.drafts)) {
    if (draft.project !== pj.id) continue;
    (me.quarantined ||= {})[id] = draft;
    delete me.drafts[id];
  }
  me.removedFrom.push(pj.id);
  me.todos = me.todos.filter(t => !pj.tasks.some(task => task.id === t.ref));
}

function filePanel(s, { who, sid, name }, draft) {
  const loc = findSession(s, sid), x = loc.sess, me = s.people[who];
  const canEdit = () => me.pid === x.pid && access(s, who, x.pid).member && x.owner === who && !x.moved && sessionAccess(s, who, loc).reach;
  if (!canEdit()) return toast(s, who, 'This file is unavailable. Check your project access.');
  const files = sessionFiles(s, x);
  const target = loc.worker?.name || 'This Mac';
  form(me, draft ? 'Make artifact' : name, draft ? 'Start a private draft on ' + target + '. You decide when to publish.' : 'Editing on ' + target,
    [draft ? fieldDef('Title', name) : fieldDef('Contents', files[name], null, true)], draft ? 'Create draft' : 'Save', value => {
      if (!canEdit()) return 'The file is unavailable. Reconnect and try again.';
      if (!draft) { files[name] = value; return; }
      if (!value) return 'Enter a title.';
      const id = nextId(s, 'draft');
      me.priv.unshift({ id, title: value, kind: 'md', project: x.pid, worker: x.worker, body: files[name], t: s.clock });
      go(s, who, 'artifact', x.pid, { art: id, tab: 'edit' });
    });
}

function libraryTools(s, who) {
  const me = s.people[who], pj = s.projects[me.pid];
  if (!access(s, who).live) return [];
  return [button('New folder', () => form(me, 'New shared folder', 'Everyone in ' + pj.name + ' can see this folder.',
    [fieldDef('Name')], 'Create', name => {
      if (!access(s, who, pj.id).live) return 'Reconnect to create a folder.';
      const folders = pj.folders ||= [...FOLDERS];
      if (!name || folders.includes(name)) return 'Choose a unique folder name.';
      folders.push(name);
    }))];
}

function versionTools(s, who, a) {
  const me = s.people[who], pj = s.projects[me.pid], n = me.ver || latest(a).n;
  const link = 'mainframe://' + pj.slug + '/artifacts/' + a.id + '/v' + n;
  const items = [button('Link to v' + n, () => form(me, 'Link to v' + n, link, [], 'Done', () => {}))];
  if (access(s, who).live) items.push(button('Rename or move', () => form(me, 'Rename or move', 'Existing links and version history stay the same.',
    [fieldDef('Title', a.title), fieldDef('Shared folder', a.folder, pj.folders || FOLDERS)], 'Save', (name, folder) => {
      if (!name || !access(s, who, pj.id).live) return 'Enter a name while connected.';
      a.title = name; a.folder = folder;
    })));
  const peer = other(who);
  if (!access(s, who).live || !pj.members.includes(peer)) return items;
  items.push(button('Request review', () => form(me, 'Request review', nameOf(peer) + ' will see a request for v' + n + ' on Project Home.',
    [fieldDef('Note')], 'Request review', note => {
      if (!access(s, who, pj.id).live || !pj.members.includes(peer)) return 'Check project access.';
      (a.reviews ||= []).push({ by: who, peer, note, n });
      toast(s, who, 'Requested review of v' + n + '.');
    })));
  const review = a.reviews?.find(r => !r.done && r.peer === who && r.n === n);
  if (review) items.push(button('Mark reviewed', () => {
    review.done = true;
    a.comments.push({ by: who, t: s.clock, v: n, text: 'Reviewed v' + n });
    activity(s, who, 'reviewed ' + a.title + ' v' + n, pj);
  }));
  return items;
}

Object.assign(ACTIONS, {
  openFile(s, p) { filePanel(s, p, false); },
  fileArtifact(s, p) { filePanel(s, p, true); },
  findArt(s, { who, value }) { s.people[who].searchArt = value; },
});
