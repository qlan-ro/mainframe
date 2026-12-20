function artifactFor(s, who, id) {
  const me = s.people[who];
  const priv = me.priv.find((a) => a.id === id);
  if (priv && (priv.project !== me.pid || !access(s, who).member)) return {};
  if (priv && !workerAvailable(s, who, priv.worker)) return { offline: true };
  if (priv) return { priv, shared: null };
  return { priv: null, shared: findShared(access(s, who).proj, id) };
}

function hasConflict(shared, draft) {
  return !!(shared && draft && latest(shared).n > draft.base);
}

function publishTarget(s, who, id) {
  const me = s.people[who];
  const acc = access(s, who);
  const { priv, shared, offline } = artifactFor(s, who, id);
  const draft = priv || me.drafts[id];
  if (offline) return { error: 'Reconnect to the worker before publishing.' };
  if (!me.online && !acc.local) return { error: 'You are offline. Reconnect to publish.' };
  if (!acc.live || me.removedFrom.includes(me.pid) || draft?.project !== me.pid || (!priv && !shared)) {
    return { error: 'Check your access and open the draft in its original project.' };
  }
  if (priv && findShared(acc.proj, id)) return { error: 'This artifact already exists. Your draft is still private.' };
  if (shared && draft.body === latest(shared).body) return { error: 'Your draft matches the published version. Make a change first.' };
  return { pj: acc.proj, draft, shared, version: shared ? latest(shared).n : 0 };
}

function reviewTarget(s, who, d) {
  if (s.people[who].pid !== d.pid) return { error: 'Open the draft in its original project.' };
  const target = publishTarget(s, who, d.id);
  if (target.error) return target;
  if (d.draft !== target.draft || d.body !== target.draft.body || d.expected !== target.version) {
    return { error: 'The content changed. Review the latest changes before publishing.' };
  }
  return target;
}

function checkReview(s, who) {
  const me = s.people[who], d = me.dialog;
  if (d?.kind !== 'publish') return;
  const target = reviewTarget(s, who, d);
  if (!target.error) return target;
  me.dialog = null;
  if (d.pid !== me.pid) return;
  d.draft.note = d.note;
  me.artTab = 'edit';
  toast(s, who, target.error);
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
    me.drafts[p.id] = { project: me.pid, body: base.body, base: latest(a).n, t: s.clock, restoredFrom: p.from || 0, title: a.title, kind: a.kind };
    me.artTab = 'edit';
    if (p.from) toast(s, p.who, 'Draft started from v' + p.from + '. Publish it to restore that content as a new version.');
  },
  draftInput(s, p) {
    const me = s.people[p.who];
    const { priv, shared } = artifactFor(s, p.who, p.id);
    const draft = priv || (shared && me.drafts[p.id]);
    if (!draft) return;
    draft.body = p.value;
    draft.t = s.clock;
  },
  draftDiscard(s, p) {
    if (!artifactFor(s, p.who, p.id).shared) return;
    delete s.people[p.who].drafts[p.id];
    s.people[p.who].artTab = 'preview';
    toast(s, p.who, 'Draft discarded. The published version is unchanged.');
  },
  publishOpen(s, { who, id, reviewed }) {
    const me = s.people[who];
    const { error, draft, shared, version } = publishTarget(s, who, id);
    if (error) return toast(s, who, error);
    if (hasConflict(shared, draft) && reviewed !== version) {
      me.artTab = 'edit';
      return toast(s, who, 'A new version arrived. Compare it with your draft before publishing.');
    }
    const folder = shared ? shared.folder : (draft.kind === 'html' ? 'Prototypes' : 'Launch');
    me.dialog = { kind: 'publish', pid: me.pid, id, draft, body: draft.body, expected: version, folder, note: draft.note || '' };
  },
  publishFolder(s, p) { if (p.review && p.review === s.people[p.who].dialog) p.review.folder = p.value; },
  publishNote(s, p) { if (p.review && p.review === s.people[p.who].dialog) p.review.note = p.value; },
  publishConfirm(s, p) {
    const me = s.people[p.who];
    const d = me.dialog;
    if (p.review && p.review !== d) return;
    const target = checkReview(s, p.who);
    if (!target) return;
    const { pj, shared, draft } = target;
    const a = shared ? nextVersion(s, p.who, shared, d) : firstPublish(s, p.who, pj, draft, d);
    me.dialog = null;
    me.ver = null;
    me.artTab = 'preview';
    const v = latest(a);
    activity(s, p.who, 'published ' + a.title + ' v' + v.n, pj);
    if (pj.cloud) logCloud(s, nameOf(p.who) + ' published ' + a.title + ' v' + v.n + ' to Shared › ' + a.folder);
    toast(s, p.who, a.title + ' v' + v.n + ' is published to Shared › ' + a.folder);
    const peer = other(p.who);
    if (pj.cloud && isMember(s, peer, pj) && s.people[peer].online) toast(s, peer, nameOf(p.who) + ' published ' + a.title + ' v' + v.n);
  },
  commentInput(s, p) { s.people[p.who].commentDraft = p.value; },
  commentAdd(s, p) {
    const me = s.people[p.who];
    const { proj: pj, live } = access(s, p.who);
    const a = findShared(pj, p.id);
    const text = me.commentDraft.trim();
    if (!a || !text || !live) return;
    a.comments.push({ id: nextId(s, 'ac'), by: p.who, t: s.clock, v: me.ver || latest(a).n, text });
    me.commentDraft = '';
    activity(s, p.who, 'commented on ' + a.title, pj);
    const peer = other(p.who);
    if (pj.cloud && isMember(s, peer, pj) && s.people[peer].online) toast(s, peer, nameOf(p.who) + ' commented on ' + a.title);
  },
});

function firstPublish(s, who, pj, priv, d) {
  const me = s.people[who];
  const a = { id: priv.id, title: priv.title, kind: priv.kind, folder: d.folder, comments: [], versions: [{ n: 1, by: who, t: s.clock, body: priv.body, note: d.note || 'First version' }] };
  pj.artifacts.push(a);
  me.priv = me.priv.filter((x) => x.id !== priv.id);
  return a;
}

function nextVersion(s, who, a, d) {
  const me = s.people[who];
  const draft = me.drafts[d.id];
  const n = latest(a).n + 1;
  const note = d.note || (draft.restoredFrom ? 'Restored v' + draft.restoredFrom : 'Updated');
  a.versions.push({ n, by: who, t: s.clock, body: draft.body, note });
  delete me.drafts[d.id];
  return a;
}
