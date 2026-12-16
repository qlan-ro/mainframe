const clone = (x) => JSON.parse(JSON.stringify(x));
const hhmm = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const nameOf = (who) => (PEOPLE[who] ? PEOPLE[who].name : who || 'Unassigned');
const other = (who) => (who === 'james' ? 'olivia' : 'james');
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

function nextId(s, prefix) { s.seq += 1; return prefix + s.seq; }
function later(s, ms, type, p) { (s.fx = s.fx || []).push({ ms, type, p }); }
function logCloud(s, text) { s.log.unshift({ t: s.clock, text }); s.log = s.log.slice(0, 30); }
function activity(s, who, text) { s.proj.activity.unshift({ t: s.clock, who, text }); s.proj.activity = s.proj.activity.slice(0, 20); }

function toast(s, who, text) {
  const p = s.people[who];
  const id = nextId(s, 'n');
  p.toasts = p.toasts.concat([{ id, text }]).slice(-2);
  later(s, 4200, 'toastDone', { who, id });
}

function isMember(s, who) {
  if (who === s.proj.owner) return true;
  return s.proj.cloud && s.proj.members.includes(who) && s.people[who].account === 'in';
}

function access(s, who) {
  const p = s.people[who];
  if (who === s.proj.owner && !s.proj.cloud) return { proj: s.proj, member: true, live: true, local: true };
  if (!p.online) return { proj: p.cache, member: !!p.cache, live: false, local: false };
  const member = isMember(s, who);
  return { proj: member ? s.proj : null, member, live: member, local: false };
}

function latest(a) { return a.versions[a.versions.length - 1]; }
function findShared(proj, id) { return proj ? proj.artifacts.find((a) => a.id === id) : null; }

function allSessions(s) {
  const out = [];
  SIDES.forEach((who) => s.people[who].sessions.forEach((x) => out.push({ sess: x, mac: who, worker: null })));
  s.workers.forEach((w) => w.sessions.forEach((x) => out.push({ sess: x, mac: null, worker: w })));
  return out;
}

function findSession(s, sid) { return allSessions(s).find((x) => x.sess.id === sid) || null; }

function hostReachable(s, who, loc) {
  if (loc.mac) return loc.mac === who || (s.people[who].online && s.people[loc.mac].online);
  return s.people[who].online && loc.worker.online;
}

function shareFor(s, sid, who) {
  return s.proj.shares.find((x) => x.sid === sid && !x.revoked && (x.scope === 'project' || x.scope === who)) || null;
}

function diffLines(a, b) {
  const A = a.split('\n');
  const B = b.split('\n');
  const L = A.map(() => new Array(B.length + 1).fill(0)).concat([new Array(B.length + 1).fill(0)]);
  for (let i = A.length - 1; i >= 0; i -= 1) {
    for (let j = B.length - 1; j >= 0; j -= 1) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { out.push({ k: 'same', t: A[i] }); i += 1; j += 1; }
    else if (i < A.length && (j >= B.length || L[i + 1][j] >= L[i][j + 1])) { out.push({ k: 'del', t: A[i] }); i += 1; }
    else { out.push({ k: 'add', t: B[j] }); j += 1; }
  }
  return out.filter((l) => l.t.trim() !== '' || l.k === 'same');
}

function diffCount(a, b) {
  const d = diffLines(a, b);
  return { add: d.filter((l) => l.k === 'add').length, del: d.filter((l) => l.k === 'del').length };
}

function mdBlocks(body) {
  return body.split('\n').filter((l) => l.trim()).map((l) => {
    if (l.startsWith('## ')) return { h2: true, text: l.slice(3) };
    if (l.startsWith('# ')) return { h1: true, text: l.slice(2) };
    if (l.startsWith('- ')) return { li: true, text: l.slice(2) };
    return { p: true, text: l };
  });
}

function htmlBlocks(body) {
  const pick = (tag) => { const m = new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(body); return m ? m[1] : ''; };
  return { h1: pick('h1') || 'Untitled page', p: pick('p'), button: pick('button') };
}

function cacheFor(s) {
  return clone({ id: s.proj.id, name: s.proj.name, owner: s.proj.owner, cloud: s.proj.cloud, members: s.proj.members,
    invites: [], tasks: s.proj.tasks, decisions: s.proj.decisions, artifacts: s.proj.artifacts,
    activity: s.proj.activity, shares: [], cachedAt: s.clock });
}
