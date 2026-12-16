const TIMED = new Set(['signinDone', 'inviteConfirm', 'inviteRespond', 'removeConfirm', 'setOnline', 'coordSend', 'coordReply', 'asstSend',
  'asstReply', 'sessionSend', 'sessionReply', 'branch', 'fork', 'shareConfirm', 'shareRevoke', 'publishConfirm', 'commentAdd', 'taskAssign',
  'taskStatus', 'taskComment', 'draftStart', 'freshStart', 'approve', 'deny', 'todoAdd', 'specialistRun', 'workerOnline', 'wzNext']);

function demoView(s, c) {
  const sideCtl = (who) => ({
    online: s.people[who].online, label: s.people[who].online ? 'Online' : 'Offline',
    cls: s.people[who].online ? 'seg-on' : 'seg-off', toggle: () => c.act('setOnline', { who, on: !s.people[who].online }),
    account: s.people[who].account === 'in' ? 'Signed in' : 'Signed out',
  });
  const pending = s.projects[FN].invites.filter((i) => i.status === 'pending').length;
  return {
    milestones: MILESTONES.map((m) => ({ value: m.id, label: m.label })),
    pick: c.pick, setPick: (e) => { c.pick = e.target.value; c.setState({ v: Date.now() }); },
    jump: () => c.jumpTo(c.pick), reset: () => c.jumpTo('start'),
    james: sideCtl('james'), olivia: sideCtl('olivia'),
    workers: s.workers.map((w) => ({ name: w.name, label: w.online ? 'Online' : 'Offline', cls: w.online ? 'seg-on' : 'seg-off', toggle: () => c.act('workerOnline', { wid: w.id, on: !w.online }) })),
    hasWorkers: s.workers.length > 0,
    failPairing: s.failPairing, toggleFail: () => { s.failPairing = !s.failPairing; c.setState({ v: Date.now() }); },
    dark: (s.mode || c.props.mode) === 'dark', toggleTheme: () => { s.mode = (s.mode || c.props.mode || 'light') === 'dark' ? 'light' : 'dark'; c.setState({ v: Date.now() }); },
    themeLabel: (s.mode || c.props.mode) === 'dark' ? 'Dark' : 'Light',
    log: s.log.slice(0, 5).map((l) => ({ time: hhmm(l.t), text: l.text })),
    summary: 'Fieldnotes · ' + (s.projects[FN].cloud ? 'Cloud · ' + s.projects[FN].members.map(nameOf).join(' and ') : 'local on James’s Mac') + ' · ' + plural(s.projects[FN].artifacts.length, 'published artifact', 'published artifacts') + (pending ? ' · ' + plural(pending, 'invitation', 'invitations') + ' pending' : '') + ' · ' + plural(s.workers.length, 'remote worker', 'remote workers'),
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
    const fn = ACTIONS[type];
    if (!fn) return;
    const s = this.world;
    if (TIMED.has(type)) s.clock += 1;
    fn(s, p || {});
    SIDES.forEach((who) => rememberTab(s.people[who]));
    const fx = s.fx || [];
    s.fx = [];
    const epoch = this.epoch;
    fx.forEach((f) => setTimeout(() => { if (this.epoch === epoch) this.act(f.type, f.p); }, f.ms));
    this.setState({ v: Date.now() });
  }

  bind(who) {
    return {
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
