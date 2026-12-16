function botHello(pj, who) {
  return { id: 'h-' + pj.id, who: 'agent', t: 530, text: 'Hi ' + nameOf(who) + '. I’m ' + pj.bot.name + ', the ' + pj.name + ' coordinator. This conversation is private to you. Ask about tasks, decisions or assets.', acts: [] };
}

function seedPerson(s, id) {
  const sessions = savedSessions(id);
  const bots = {};
  PROJECT_IDS.filter((pid) => pid !== FN).forEach((pid) => {
    const pj = s.projects[pid];
    bots[pid] = { coord: pj.members.includes(id) ? [botHello(pj, id)] : [], coordDraft: '', coordBusy: false };
  });
  return {
    id, account: 'out', online: true, caches: {}, removedFrom: [],
    route: 'session', tabs: [sessions[1].id, sessions[0].id], query: '', art: null, artTab: 'preview', ver: null, cmpA: 0, cmpB: 0, sid: sessions[0].id, setTab: 'members',
    dialog: null, toasts: [], drafts: {}, priv: [], sessions, todos: [], asst: [], coord: [],
    coordDraft: '', asstDraft: '', newTodo: '', commentDraft: '', taskOpen: null, taskDraft: '',
    delegation: 'ask', fresh: { prompt: '', worker: 'mac', mode: 'direct' }, pid: FN, bots,
  };
}

function seedJames(s) {
  const p = seedPerson(s, 'james');
  p.todos = [
    { id: 'td1', text: 'Reply to the printer quote', done: false, project: '' },
    { id: 'td2', text: 'Dentist at 16:30', done: false, project: '' },
    { id: 'td3', text: 'Check palette contrast', done: false, project: 'Fieldnotes' },
  ];
  p.priv = [{ id: 'interview-notes', title: 'Interview notes', kind: 'md', body: TEXT.interview, t: 548 }];
  p.coord = [{ id: 'c0', who: 'agent', t: 550, text: 'Hi James. I keep track of Fieldnotes for you. Ask about tasks, decisions or assets.', acts: [] }];
  p.asst = [{ id: 'a0', who: 'agent', t: 550, text: 'Good morning. You have 3 items today and nothing overdue.', acts: [] }];
  return p;
}

function seedOlivia(s) {
  const p = seedPerson(s, 'olivia');
  p.todos = [
    { id: 'tm1', text: 'Export the moodboard', done: false, project: 'Pressbook' },
    { id: 'tm2', text: 'Call the printer at 15:00', done: false, project: '' },
  ];
  p.pid = PB;
  p.asst = [{ id: 'a0', who: 'agent', t: 550, text: 'Morning, Olivia. Pressbook goes to the printer on 14 March.', acts: [] }];
  return p;
}

function seed() {
  const s = {
    clock: 600, seq: 100, epoch: 0, mode: '', failPairing: false,
    projects: { [FN]: seedFieldnotes(), [WM]: seedWaymark(), [PB]: seedPressbook(), [LD]: seedLarder() },
    servers: [{ id: 'studio-box', host: 'studio-box.lan', os: 'Ubuntu 24.04', owner: 'james', daemon: false }],
    workers: [],
    log: [{ t: 600, text: 'Both Macs are running locally. No one is signed in to Mainframe Cloud.' }],
  };
  s.people = { james: seedJames(s), olivia: seedOlivia(s) };
  return s;
}
