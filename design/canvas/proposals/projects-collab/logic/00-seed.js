const PEOPLE = {
  james: { name: 'James', email: 'james@fieldnotes.example', mac: 'James’s MacBook Pro' },
  olivia: { name: 'Olivia', email: 'olivia@pressbook.example', mac: 'Olivia’s MacBook Air' },
};
const SIDES = ['james', 'olivia'];
const FOLDERS = ['Brand', 'Launch', 'Prototypes'];
const ACTIONS = {};

const TEXT = {
  brand1: '# Brand guide\n\n## Colour\n- Moss green for actions\n- Paper white for pages\n\n## Type\n- System fonts only\n- Headings in semibold',
  brand2: '# Brand guide\n\n## Colour\n- Moss green for actions\n- Paper white for pages\n- Clay for warnings\n\n## Type\n- System fonts only\n- Headings in semibold\n\n## Logo\n- Keep 16 px clear space',
  launch: '# Launch note\n\nFieldnotes 1.0 lets field teams write notes offline and sync later.\n\n## What is new\n- Offline notebooks\n- Shared tags\n\n## Date\n- 20 January',
  pricing: '<h1>Plans for field teams</h1>\n<p>Start with one notebook. Add your team when you are ready.</p>\n<button>Start a notebook</button>',
  interview: '# Interview notes\n\n- Rangers lose signal for most of the day\n- They want maps that work offline',
};

function seedTasks() {
  return [
    { id: 'FN-12', title: 'Finalise the brand palette', status: 'In progress', assignee: 'james', comments: [] },
    { id: 'FN-14', title: 'Write the launch note', status: 'To do', assignee: 'james', comments: [] },
    { id: 'FN-15', title: 'Prototype the plans page', status: 'To do', assignee: '', comments: [] },
    { id: 'FN-9', title: 'Review the offline sync spec', status: 'In review', assignee: 'james', comments: [] },
  ];
}

function seedProject() {
  return {
    id: 'prj_fn7q2', name: 'Fieldnotes', owner: 'james', cloud: false, members: ['james'], invites: [],
    tasks: seedTasks(),
    decisions: [
      { id: 'D-3', text: 'Moss green is the action colour' },
      { id: 'D-5', text: 'Launch on 20 January' },
      { id: 'D-6', text: 'Notes stay readable offline' },
    ],
    artifacts: [{
      id: 'brand-guide', title: 'Brand guide', kind: 'md', folder: 'Brand', comments: [],
      versions: [{ n: 1, by: 'james', t: 540, body: TEXT.brand1, note: 'First version' }],
    }],
    activity: [{ t: 540, who: 'james', text: 'published Brand guide v1' }],
    shares: [],
  };
}

function seedPerson(id) {
  const sessions = savedSessions(id);
  return {
    id, account: 'out', online: true, cache: null, notice: null,
    route: 'session', tabs: [sessions[1].id, sessions[0].id], query: '', art: null, artTab: 'preview', ver: null, cmpA: 0, cmpB: 0, sid: sessions[0].id, setTab: 'members',
    dialog: null, toasts: [], drafts: {}, priv: [], sessions, todos: [], asst: [], coord: [],
    coordDraft: '', asstDraft: '', newTodo: '', commentDraft: '', taskOpen: null, taskDraft: '',
    delegation: 'ask', fresh: { prompt: '', worker: 'mac', mode: 'direct' }, localProjects: [],
  };
}

function seedJames() {
  const p = seedPerson('james');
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

function seedOlivia() {
  const p = seedPerson('olivia');
  p.todos = [
    { id: 'tm1', text: 'Export the moodboard', done: false, project: 'Pressbook' },
    { id: 'tm2', text: 'Call the printer at 15:00', done: false, project: '' },
  ];
  p.localProjects = [{ id: 'pressbook', name: 'Pressbook', letter: 'P' }];
  p.asst = [{ id: 'a0', who: 'agent', t: 550, text: 'Morning, Olivia. Pressbook has one open task.', acts: [] }];
  return p;
}

function seed() {
  return {
    clock: 600, seq: 100, epoch: 0, mode: '', failPairing: false,
    proj: seedProject(),
    servers: [{ id: 'studio-box', host: 'studio-box.lan', os: 'Ubuntu 24.04', owner: 'james', daemon: false }],
    workers: [],
    log: [{ t: 600, text: 'Both Macs are running locally. No one is signed in to Mainframe Cloud.' }],
    people: { james: seedJames(), olivia: seedOlivia() },
  };
}
