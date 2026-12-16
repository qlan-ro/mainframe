const clone = (x) => JSON.parse(JSON.stringify(x));
const hhmm = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const nameOf = (who) => (PEOPLE[who] ? PEOPLE[who].name : who || 'Unassigned');
const other = (who) => (who === 'james' ? 'olivia' : 'james');
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

function nextId(s, prefix) { s.seq += 1; return prefix + s.seq; }
function later(s, ms, type, p) { (s.fx = s.fx || []).push({ ms, type, p }); }
function logCloud(s, text) { s.log.unshift({ t: s.clock, text }); s.log = s.log.slice(0, 30); }
function activity(s, who, text, proj) {
  const pj = proj || s.proj;
  pj.activity.unshift({ t: s.clock, who, text });
  pj.activity = pj.activity.slice(0, 20);
}

function toast(s, who, text) {
  const p = s.people[who];
  const id = nextId(s, 'n');
  p.toasts = p.toasts.concat([{ id, text }]).slice(-2);
  later(s, 4200, 'toastDone', { who, id });
}

const hubId = (me) => (me.pid === WM ? WM : FN);
const hubOf = (s, id) => (id === WM ? s.waymark : s.proj);

function isMember(s, who, proj) {
  const pj = proj || s.proj;
  if (who === pj.owner && !pj.cloud) return true;
  return pj.cloud && pj.members.includes(who) && s.people[who].account === 'in';
}

function access(s, who, pid) {
  const p = s.people[who];
  const id = pid || hubId(p);
  const pj = hubOf(s, id);
  if (who === pj.owner && !pj.cloud) return { proj: pj, member: true, live: true, local: true };
  if (!p.online) {
    const cached = id === WM ? p.wcache : p.cache;
    return { proj: cached, member: !!cached, live: false, local: false };
  }
  const member = isMember(s, who, pj);
  return { proj: member ? pj : null, member, live: member, local: false, signedOut: p.account !== 'in' };
}

function sharedById(s, id) { return findShared(s.proj, id) || findShared(s.waymark, id); }
function projOfArt(s, id) { return findShared(s.waymark, id) ? s.waymark : s.proj; }

function currentProjectName(s, who) {
  const me = s.people[who];
  const local = me.localProjects.find((x) => x.id === me.pid);
  if (local) return local.name;
  if (me.pid === WM) return s.waymark.name;
  return access(s, who, FN).proj ? s.proj.name : (me.localProjects[0] || s.proj).name;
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

function cacheFor(s, proj) {
  const pj = proj || s.proj;
  return Object.assign(clone(pj), { invites: [], shares: [], cachedAt: s.clock });
}
