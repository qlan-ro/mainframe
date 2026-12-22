const KIND_LABEL = { md: 'Markdown', html: 'HTML prototype · 3 files' };
const privFor = (me) => me.priv.filter((a) => a.project === me.pid);

function libraryView(s, who, b) {
  const me = s.people[who];
  const acc = access(s, who);
  const proj = acc.proj;
  const folders = (proj?.folders || FOLDERS).map((name) => {
    const items = proj ? proj.artifacts.filter((a) => a.folder === name && (!me.searchArt || a.title.toLowerCase().includes(me.searchArt.toLowerCase()))) : [];
    return {
      name, empty: items.length === 0,
      items: items.map((a) => ({
        title: a.title, kind: KIND_LABEL[a.kind], meta: 'v' + latest(a).n + ' · ' + nameOf(latest(a).by) + ' · ' + hhmm(latest(a).t),
        hasDraft: !!me.drafts[a.id], on: b.on('nav', { route: 'artifact', art: a.id }),
      })),
    };
  });
  const priv = privFor(me).filter(a => !me.searchArt || a.title.toLowerCase().includes(me.searchArt.toLowerCase()));
  const hub = hubOf(s, me.pid);
  return {
    folders, tools: b.ops(libraryTools(s, who)), search: me.searchArt || '', find: b.val('findArt'),
    priv: priv.map((a) => ({ title: a.title, kind: workerAvailable(s, who, a.worker) ? KIND_LABEL[a.kind] : 'Worker unavailable', on: b.on('nav', { route: 'artifact', art: a.id }) })),
    hasPriv: priv.length > 0, noPriv: priv.length === 0,
    emptyPriv: 'No private drafts. Ask ' + hub.bot.name + ' to draft something.',
    sharedNote: acc.local ? 'Only you can open these until you invite someone.' : 'Every member of ' + hub.name + ' can open these and publish updates.',
  };
}

function bodyBlocks(kind, body) {
  return { md: kind === 'md', html: kind === 'html', blocks: kind === 'md' ? mdBlocks(body) : [], page: kind === 'html' ? htmlBlocks(body) : {} };
}

function artPreview(s, who, f, b) {
  const me = s.people[who];
  const a = f.shared;
  const v = a ? (me.ver && a.versions.find((x) => x.n === me.ver)) || latest(a) : null;
  const body = a ? v.body : f.priv.body;
  const old = !!(a && me.ver && me.ver !== latest(a).n);
  return Object.assign(bodyBlocks(f.kind, body), {
    old, oldText: old ? 'You’re viewing v' + v.n + ' from ' + hhmm(v.t) + '. The latest is v' + latest(a).n + '.' : '',
    backToLatest: b.on('viewVersion', { n: null }),
    draftHint: !!(a && me.drafts[a.id]), files: f.kind === 'html' ? ['index.html', 'styles.css', 'logo.svg'] : [],
  });
}

function artEdit(s, who, f, b) {
  const me = s.people[who];
  const id = me.art;
  const draft = me.drafts[id];
  const a = f.shared;
  const out = { isPriv: !!f.priv, hasDraft: !!draft, needsDraft: !!(a && !draft), removed: !!(draft && !a) };
  out.body = f.priv ? f.priv.body : draft ? draft.body : '';
  out.input = b.val('draftInput', { id });
  out.startDraft = b.on('draftStart', { id });
  out.startLabel = a ? 'Start a private draft from v' + latest(a).n : '';
  out.baseText = draft ? (draft.restoredFrom ? 'Restoring v' + draft.restoredFrom + ' as a private draft on top of v' : 'Private draft from v') + draft.base + ' · saved on this Mac at ' + hhmm(draft.t) : f.priv ? 'Private draft · saved on ' + (s.workers.find(w => w.id === f.priv.worker)?.name || 'this Mac') : '';
  out.discard = b.on('draftDiscard', { id });
  out.publish = b.on('publishOpen', { id, reviewed: a ? latest(a).n : 0 });
  out.blocked = f.priv || draft ? publishTarget(s, who, id).error || '' : '';
  out.cantPublish = !!out.blocked;
  out.conflict = hasConflict(a, draft);
  out.conflictText = out.conflict ? 'v' + latest(a).n + ' was published by ' + nameOf(latest(a).by) + ' at ' + hhmm(latest(a).t) + ' after you started from v' + draft.base + '. Your draft is kept. Nothing publishes until you decide.' : '';
  out.diff = out.conflict ? diffView(latest(a).body, draft.body) : [];
  out.latestLabel = out.conflict ? 'v' + latest(a).n : '';
  out.canEdit = out.isPriv || out.hasDraft;
  return out;
}

function diffView(a, bText) {
  return diffLines(a, bText).map((l) => ({ text: l.t || ' ', sign: l.k === 'add' ? '+' : l.k === 'del' ? '−' : ' ', cls: 'diff-' + l.k }));
}

function artHistory(s, who, f, b) {
  const me = s.people[who];
  const a = f.shared;
  if (!a) return { versions: [] };
  const acc = access(s, who);
  const n = latest(a).n;
  const A = me.cmpA || Math.max(1, n - 1);
  const B = me.cmpB || n;
  const va = a.versions.find((x) => x.n === A) || a.versions[0];
  const vb = a.versions.find((x) => x.n === B) || latest(a);
  const counts = diffCount(va.body, vb.body);
  return {
    versions: a.versions.slice().reverse().map((v) => ({
      n: 'v' + v.n, by: nameOf(v.by), time: hhmm(v.t), note: v.note, isLatest: v.n === n,
      view: b.on('viewVersion', { n: v.n }), restore: b.on('draftStart', { id: a.id, from: v.n }),
      canRestore: v.n !== n && acc.live && !me.drafts[a.id],
    })),
    options: a.versions.map((v) => ({ value: String(v.n), label: 'v' + v.n + ' · ' + nameOf(v.by) })),
    a: String(va.n), b: String(vb.n), setA: b.val('cmpSet', { side: 'cmpA' }), setB: b.val('cmpSet', { side: 'cmpB' }),
    diff: diffView(va.body, vb.body), summary: '+' + counts.add + ' −' + counts.del + ' lines from v' + va.n + ' to v' + vb.n,
    single: a.versions.length < 2, multi: a.versions.length > 1,
  };
}

function artComments(s, who, f, b) {
  const me = s.people[who];
  const a = f.shared;
  const acc = access(s, who);
  if (!a) return { list: [] };
  return {
    list: a.comments.map((c) => ({ by: nameOf(c.by), time: hhmm(c.t), v: 'on v' + c.v, text: c.text })),
    empty: a.comments.length === 0,
    draft: me.commentDraft, input: b.val('commentInput'), add: b.on('commentAdd', { id: a.id }),
    off: !acc.live, cant: !acc.live || !me.commentDraft.trim(),
    placeholder: acc.live ? 'Comment on v' + (me.ver || latest(a).n) : 'Offline. Comments wait for a connection.',
  };
}

function artifactView(s, who, b) {
  const me = s.people[who];
  if (me.route !== 'artifact' || !me.art) return { ok: false };
  const f = artifactFor(s, who, me.art);
  const draft = me.drafts[me.art];
  if (!f.priv && !f.shared) return { ok: false, missing: true, reason: f.offline ? 'Reconnect to the worker to open this draft.' : 'Check your project access.' };
  const item = f.priv || f.shared;
  f.kind = item.kind;
  const a = f.shared;
  const conflict = hasConflict(a, draft);
  const tab = (k) => ({ cls: cls(me.artTab === k), on: b.on('artTab', { tab: k }), sel: me.artTab === k ? 'true' : 'false' });
  const status = a ? 'Published v' + latest(a).n + ' by ' + nameOf(latest(a).by) + ' at ' + hhmm(latest(a).t) + ' · Shared › ' + a.folder : item.personal ? 'Personal artifact · not in any project' : 'Private draft · only you can see it';
  return {
    ok: true, tools: b.ops(a ? versionTools(s, who, a) : []), title: item.title, kind: KIND_LABEL[item.kind], status, isShared: !!a, isPrivate: !a,
    link: 'mainframe://' + hubOf(s, me.pid).slug + '/artifacts/' + me.art,
    chip: draft ? (conflict ? 'Newer version available' : 'Your draft from v' + draft.base) : '',
    hasChip: !!draft, chipCls: conflict ? 'chip chip-warn' : 'chip',
    tabs: { preview: tab('preview'), edit: tab('edit'), history: tab('history'), comments: tab('comments') },
    t: { preview: me.artTab === 'preview', edit: me.artTab === 'edit', history: me.artTab === 'history' && !!a, comments: me.artTab === 'comments' && !!a },
    preview: artPreview(s, who, f, b), edit: artEdit(s, who, f, b), history: artHistory(s, who, f, b), comments: artComments(s, who, f, b),
    back: b.on('nav', { route: 'artifacts' }),
    commentCount: a ? String(a.comments.length) : '0',
  };
}
