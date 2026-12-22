function folderKnown(me, f) {
  return f.worker === 'mac' || me.links?.[(f.pid || me.pid) + '/' + f.worker + '/' + f.folder];
}

function folderKey(me, x) {
  if (x.workspace) return x.workspace;
  return x.worker === 'mac' ? x.folder || x.pid : x.worker + '/' + (folderKnown(me, x) || x.pid);
}

function workerAvailable(s, who, worker) {
  if (!worker || worker === 'mac') return true;
  const w = s.workers.find(v => v.id === worker);
  return w?.online && s.people[who].online && canUse(s, who, w);
}

function workerControls(s, who, w) {
  if (who !== w.owner) return [];
  const me = s.people[who], peer = other(who), options = [];
  if (w.kind === 'project' && s.projects[w.pid].members.includes(peer)) {
    const blocked = w.denied?.includes(peer);
    options.push(button((blocked ? 'Restore access for ' : 'Revoke access for ') + nameOf(peer), () => {
      form(me, w.name, blocked ? 'Existing work returns. Personal shares stay closed.' : 'Access ends now. Running jobs can finish. Nobody else can approve them.',
        [], blocked ? 'Restore' : 'Revoke', () => {
          if (!me.online) return 'Reconnect to change access.';
          w.denied = blocked ? [] : [peer];
          if (!blocked) endShares(s, peer, s.projects[w.pid], w);
          if (s.people[peer].online) toast(s, peer, w.name + (blocked ? ' is available again.' : ' access ended.'));
        });
    }));
  }
  if (w.online && w.status === 'ready') {
    for (const provider of w.providers.filter(v => v.state === 'ready')) {
      options.push(button('Reconnect ' + provider.label, () => form(me, provider.label, 'Simulate signing in again on ' + w.name + '. Other sessions keep running.',
        [], 'Sign in', () => { ACTIONS.workerSignin(s, { who, wid: w.id, pid: provider.id }); })));
    }
  }
  options.push(button('Retire', () => form(me, 'Retire ' + w.name + '?', 'Sessions and drafts here become unavailable. Published versions remain available.',
    [], 'Retire worker', () => { w.online = false; w.retired = true; })));
  return options;
}

function endShares(s, who, pj, worker) {
  for (const sh of pj.shares) {
    if (worker && !worker.sessions.some(x => x.id === sh.sid)) continue;
    if (sh.owner === who || sh.scope === who) sh.revoked = true;
  }
}

Object.assign(ACTIONS, {
  connectFolder(s, { who }) {
    const me = s.people[who], f = me.fresh;
    form(me, 'Choose folder on worker', 'Use an existing folder on this worker. Changes on your Mac do not sync.',
      [fieldDef('Worker folder'), fieldDef('Revision', 'main')], 'Use folder', (path, revision) => {
        if (!path) return 'Choose a folder.';
        (me.links ||= {})[me.pid + '/' + f.worker + '/' + f.folder] = path + ' · ' + revision;
      });
  },
  signout(s, { who }) {
    const me = s.people[who];
    me.account = 'out';
    me.caches = {};
    me.route = 'mywork';
    me.pid = projectOptions(s, who)[0]?.id || NONE;
  },
  move(s, { who, sid }) {
    const me = s.people[who], x = findSession(s, sid).sess;
    const choices = runTargets(s, who).filter(t => t.ok && t.id !== x.worker).map(t => ({ label: t.label, value: t.id }));
    if (!choices.length) return toast(s, who, 'Connect another worker first.');
    form(me, 'Continue on another worker', 'Move this conversation and current Git changes once. The original stays read-only. Sign-ins, ignored files and drafts stay behind.',
      [fieldDef('Destination', choices[0].value, choices)], 'Continue', worker => {
        if (!workerAvailable(s, who, worker) || !workerAvailable(s, who, x.worker) || x.busy || x.moved) return 'Both workers must be available and the session idle.';
        const target = s.workers.find(w => w.id === worker), id = nextId(s, 's');
        const copy = { ...clone(x), worker, id, draft: '', messages: x.messages.map(m => ({ ...m, acts: [] })) };
        copy.workspace = 'worktree-' + id;
        me.files[copy.workspace] = clone(sessionFiles(s, x));
        copy.messages.push(msg(s, 'note', 'Continued in a fresh worktree. Later edits stay separate.'));
        (target || me).sessions.unshift(copy);
        x.moved = id;
        go(s, who, 'session', x.pid, { sid: id });
      });
  },
});
