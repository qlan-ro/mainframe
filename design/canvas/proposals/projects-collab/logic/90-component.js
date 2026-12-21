const TIMED = new Set(['phoneSend', 'signinDone', 'inviteConfirm', 'inviteRespond', 'removeConfirm', 'setOnline', 'coordSend', 'coordReply', 'asstSend',
  'asstReply', 'sessionSend', 'sessionReply', 'branch', 'fork', 'shareConfirm', 'shareRevoke', 'publishConfirm', 'commentAdd', 'taskAssign',
  'taskStatus', 'taskComment', 'draftStart', 'freshStart', 'approve', 'deny', 'todoAdd', 'specialistRun', 'workerOnline', 'wzNext']);

ACTIONS.changeTheme = s => { s.mode = s.mode === 'dark' ? 'light' : 'dark'; };
ACTIONS.refreshUsage = (s, { who }) => toast(s, who, 'Usage refreshed.');

function demoView(s, c) {
  const sideCtl = (who) => ({
    switchDevice: () => c.act('switchDevice', { who }), deviceLabel: s.people[who].pocket.open ? 'Show Mac' : 'Show Pocket',
    online: s.people[who].online, label: s.people[who].online ? 'Online' : 'Offline',
    cls: s.people[who].online ? 'seg-on' : 'seg-off', toggle: () => c.act('setOnline', { who, on: !s.people[who].online }),
    account: s.people[who].account === 'in' ? 'Signed in' : 'Signed out',
  });
  const projects = allProjects(s).filter(p => p.id !== NONE && !p.deleted);
  return {
    approvals: allSessions(s).filter(loc => !!loc.worker && canRespond(s, { who: loc.sess.owner, pocket: true }, loc)).map(({ sess }) => ({
      label: nameOf(sess.owner) + ' · Pocket · ' + sess.run.id + ' · npm ci',
      approve: () => c.act('approve', { who: sess.owner, sid: sess.id, pocket: true }),
      deny: () => c.act('deny', { who: sess.owner, sid: sess.id, pocket: true }),
    })),
    milestones: MILESTONES.map((m) => ({ value: m.id, label: m.label })),
    pick: c.pick, setPick: (e) => { c.pick = e.target.value; c.setState({ v: Date.now() }); },
    jump: () => c.jumpTo(c.pick), reset: () => c.jumpTo('start'), empty: () => c.jumpTo('empty'),
    james: sideCtl('james'), olivia: sideCtl('olivia'),
    workers: s.workers.filter(w => !w.retired).map((w) => ({ name: w.name, label: w.online ? 'Online' : 'Offline', cls: w.online ? 'seg-on' : 'seg-off', toggle: () => c.act('workerOnline', { wid: w.id, on: !w.online }) })),
    hasWorkers: s.workers.some(w => !w.retired),
    failPairing: s.failPairing, toggleFail: () => { s.failPairing = !s.failPairing; c.setState({ v: Date.now() }); },
    dark: (s.mode || c.props.mode) === 'dark', toggleTheme: () => { s.mode = (s.mode || c.props.mode || 'light') === 'dark' ? 'light' : 'dark'; c.setState({ v: Date.now() }); },
    themeLabel: (s.mode || c.props.mode) === 'dark' ? 'Dark' : 'Light',
    log: s.log.slice(0, 5).map((l) => ({ time: hhmm(l.t), text: l.text })),
    summary: plural(projects.length, 'project', 'projects') + ' · ' + projects.filter(x => x.cloud).length + ' in Cloud · ' + plural(s.workers.filter(w => !w.retired).length, 'remote worker', 'remote workers'),
    clock: hhmm(s.clock),
  };
}

class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.world = seed();
    this.epoch = 0;
    this.pick = 'start';
    this.state = { v: 0 };
  }

  componentWillUnmount() { this.epoch += 1; }

  jumpTo(id) {
    this.epoch += 1;
    const mode = this.world.mode;
    this.world = id === 'start' ? seed() : buildMilestone(id);
    this.world.mode = mode;
    this.pick = id;
    this.setState({ v: Date.now() });
  }

  act(type, p) {
    const fn = type === 'run' ? p.run : ACTIONS[type];
    if (!fn) return;
    const s = this.world;
    if (p?.who && ['nav','phoneOpen','switchDevice','newChat','openBot','closeTab','freshStart'].includes(type)) s.people[p.who].menu = '';
    if (type === 'changeTheme' && !s.mode) s.mode = this.props.mode;
    if (TIMED.has(type) && !p.reply) s.clock += 1;
    fn(s, p || {});
    SIDES.forEach((who) => {
      checkReview(s, who);
      rememberTab(s.people[who]);
    });
    const fx = s.fx || [];
    s.fx = [];
    const epoch = this.epoch;
    fx.forEach((f) => setTimeout(() => { if (this.epoch === epoch) this.act(f.type, f.p); }, f.ms));
    this.setState({ v: Date.now() });
  }

  bind(who) {
    return {
      refresh: () => this.setState({ v: Date.now() }),
      ops: items => items.map(item => ({ ...item, run: () => this.act('run', item) })),
      on: (type, p) => () => this.act(type, Object.assign({ who }, p || {})),
      val: (type, p) => (e) => this.act(type, Object.assign({ who, value: e.target.value }, p || {})),
      key: (type, p) => (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.act(type, Object.assign({ who }, p || {})); } },
    };
  }

  renderVals() {
    const s = this.world;
    const mode = s.mode || this.props.mode || 'light';
    return { mode, d: viewFor(s, 'james', this.bind('james')), m: viewFor(s, 'olivia', this.bind('olivia')), demo: demoView(s, this) };
  }
}
