function artifactFor(s, who, id) {
  const me = s.people[who];
  const priv = me.priv.find((a) => a.id === id);
  if (priv) return { priv, shared: null };
  return { priv: null, shared: findShared(access(s, who).proj, id) };
}

function publishCheck(s, who, id) {
  const me = s.people[who];
  const acc = access(s, who);
  const draft = me.drafts[id];
  const live = sharedById(s, id);
  if (!me.online && !acc.local) return 'You are offline. Your draft is saved on this Mac. Reconnect to publish.';
  if (!acc.member || me.removedFrom.includes(me.pid)) return 'You no longer have access to ' + hubOf(s, me.pid).name + ', so this draft can’t be published there.';
  if (draft && live && latest(live).n > draft.base) return 'v' + latest(live).n + ' was published after you started this draft. Compare and reconcile first.';
  if (draft && live && draft.body === latest(live).body) return 'Your draft matches the published version. Make a change first.';
  return '';
}

Object.assign(ACTIONS, {
  artTab(s, p) { s.people[p.who].artTab = p.tab; },
  viewVersion(s, p) { const me = s.people[p.who]; me.ver = p.n; me.artTab = 'preview'; },
  cmpSet(s, p) { s.people[p.who][p.side] = Number(p.value); },
  draftStart(s, p) {
    const me = s.people[p.who];
    const a = artifactFor(s, p.who, p.id).shared;
    if (!a || me.drafts[p.id]) return;
    const base = p.from ? a.versions.find((v) => v.n === p.from) : latest(a);
    me.drafts[p.id] = { body: base.body, base: latest(a).n, t: s.clock, conflict: false, restoredFrom: p.from || 0, title: a.title, kind: a.kind };
    me.artTab = 'edit';
    if (p.from) toast(s, p.who, 'Draft started from v' + p.from + '. Publish it to restore that content as a new version.');
  },
  draftInput(s, p) {
    const me = s.people[p.who];
    const priv = me.priv.find((a) => a.id === p.id);
    if (priv) { priv.body = p.value; return; }
    if (me.drafts[p.id]) { me.drafts[p.id].body = p.value; me.drafts[p.id].t = s.clock; }
  },
  draftDiscard(s, p) {
    delete s.people[p.who].drafts[p.id];
    s.people[p.who].artTab = 'preview';
    toast(s, p.who, 'Draft discarded. The published version is unchanged.');
  },
  reconcile(s, p) {
    const me = s.people[p.who];
    const d = me.drafts[p.id];
    const a = sharedById(s, p.id);
    if (!d || !a || !me.online) return;
    if (p.mode === 'theirs') { d.body = latest(a).body; }
    d.base = latest(a).n;
    d.conflict = false;
    toast(s, p.who, p.mode === 'theirs' ? 'Draft reset to v' + d.base + '.' : 'Draft now builds on v' + d.base + '. Check it, then publish when ready.');
  },
  publishOpen(s, p) {
    const me = s.people[p.who];
    const id = p.id;
    const priv = me.priv.find((a) => a.id === id);
    const shared = sharedById(s, id);
    if (!priv && !me.drafts[id]) return;
    me.dialog = { kind: 'publish', id, folder: shared ? shared.folder : (priv.kind === 'html' ? 'Prototypes' : 'Launch'), note: '', error: '' };
  },
  publishFolder(s, p) { s.people[p.who].dialog.folder = p.value; },
  publishNote(s, p) { s.people[p.who].dialog.note = p.value; },
  publishConfirm(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    const err = publishCheck(s, p.who, d.id);
    if (err) { d.error = err; return; }
    const priv = me.priv.find((a) => a.id === d.id);
    const a = priv ? firstPublish(s, p.who, priv, d) : nextVersion(s, p.who, d);
    me.dialog = null;
    me.ver = null;
    me.artTab = 'preview';
    const v = latest(a);
    const pj = projOfArt(s, a.id);
    activity(s, p.who, 'published ' + a.title + ' v' + v.n, pj);
    logCloud(s, nameOf(p.who) + ' published ' + a.title + ' v' + v.n + ' to Shared › ' + a.folder);
    toast(s, p.who, a.title + ' v' + v.n + ' is published to Shared › ' + a.folder);
    const peer = other(p.who);
    if (pj.cloud && isMember(s, peer, pj) && s.people[peer].online) toast(s, peer, nameOf(p.who) + ' published ' + a.title + ' v' + v.n);
  },
  commentInput(s, p) { s.people[p.who].commentDraft = p.value; },
  commentAdd(s, p) {
    const me = s.people[p.who];
    const a = sharedById(s, p.id);
    const pj = projOfArt(s, p.id);
    const text = me.commentDraft.trim();
    if (!a || !text || !access(s, p.who, pj.id).live) return;
    a.comments.push({ id: nextId(s, 'ac'), by: p.who, t: s.clock, v: me.ver || latest(a).n, text });
    me.commentDraft = '';
    activity(s, p.who, 'commented on ' + a.title, pj);
    const peer = other(p.who);
    if (pj.cloud && isMember(s, peer, pj) && s.people[peer].online) toast(s, peer, nameOf(p.who) + ' commented on ' + a.title);
  },
  keepPersonal(s, p) {
    const me = s.people[p.who];
    const d = me.drafts[p.id];
    if (!d) return;
    me.priv.push({ id: p.id + '-mine', title: d.title + ' (my copy)', kind: d.kind, body: d.body, t: s.clock, personal: true });
    delete me.drafts[p.id];
    me.art = p.id + '-mine';
    toast(s, p.who, 'Saved as a personal artifact. It isn’t linked to any project.');
  },
});

function firstPublish(s, who, priv, d) {
  const me = s.people[who];
  const a = { id: priv.id, title: priv.title, kind: priv.kind, folder: d.folder, comments: [], versions: [{ n: 1, by: who, t: s.clock, body: priv.body, note: d.note || 'First version' }] };
  hubOf(s, me.pid).artifacts.push(a);
  me.priv = me.priv.filter((x) => x.id !== priv.id);
  return a;
}

function nextVersion(s, who, d) {
  const me = s.people[who];
  const a = sharedById(s, d.id);
  const draft = me.drafts[d.id];
  const n = latest(a).n + 1;
  const note = d.note || (draft.restoredFrom ? 'Restored v' + draft.restoredFrom : 'Updated');
  a.versions.push({ n, by: who, t: s.clock, body: draft.body, note });
  delete me.drafts[d.id];
  return a;
}
