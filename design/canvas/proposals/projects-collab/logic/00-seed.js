const PEOPLE = {
  james: { name: 'James', email: 'james@fieldnotes.example', mac: 'James’s MacBook Pro' },
  olivia: { name: 'Olivia', email: 'olivia@pressbook.example', mac: 'Olivia’s MacBook Air' },
};
const SIDES = ['james', 'olivia'];
const FN = 'prj_fn7q2';
const WM = 'prj_wm3k8';
const PB = 'prj_pb5n1';
const LD = 'prj_ld8r4';
const PROJECT_IDS = [FN, WM, PB, LD];
const FOLDERS = ['Brand', 'Launch', 'Prototypes'];
const ACTIONS = {};

const TEXT = {
  brand1: '# Brand guide\n\n## Colour\n- Moss green for actions\n- Paper white for pages\n\n## Type\n- System fonts only\n- Headings in semibold',
  brand2: '# Brand guide\n\n## Colour\n- Moss green for actions\n- Paper white for pages\n- Clay for warnings\n\n## Type\n- System fonts only\n- Headings in semibold\n\n## Logo\n- Keep 16 px clear space',
  launch: '# Launch note\n\nFieldnotes 1.0 lets field teams write notes offline and sync later.\n\n## What is new\n- Offline notebooks\n- Shared tags\n\n## Date\n- 20 January',
  pricing: '<h1>Plans for field teams</h1>\n<p>Start with one notebook. Add your team when you are ready.</p>\n<button>Start a notebook</button>',
  routes: '# Route style guide\n\n## Difficulty\n- Green circle for easy trails\n- Blue square for moderate trails\n- Black diamond for hard trails\n\n## Lines\n- Dashed lines for seasonal paths',
  print: '# Print checklist\n\n## Files\n- One PDF/X-4 file for the whole catalogue\n- 3 mm bleed on every page\n\n## Images\n- 300 dpi minimum at print size\n- A credit for every photograph',
  importSpec: '# Recipe import spec\n\n## Sources\n- Pasted text\n- Links with recipe metadata\n\n## Fallback\n- Read the page as plain text when it has no metadata',
  interview: '# Interview notes\n\n- Rangers lose signal for most of the day\n- They want maps that work offline',
};

function seedProject(base) {
  return Object.assign({ cloud: false, invites: [], shares: [], knowledge: [] }, base, {
    members: base.members || [base.owner],
    artifacts: base.artifacts.map(([id, title, folder, by, t, body]) => ({
      id, title, kind: 'md', folder, comments: [], versions: [{ n: 1, by, t, body, note: 'First version' }],
    })),
  });
}

const task = (id, title, status, assignee) => ({ id, title, status, assignee, comments: [] });

function seedFieldnotes() {
  return seedProject({
    knowledge: ['Moss green is the action colour'],
    id: FN, name: 'Fieldnotes', letter: 'F', slug: 'fieldnotes', owner: 'james',
    bot: { name: 'Atlas', instructions: 'Answer from Fieldnotes’ tasks, project knowledge and published artifacts. Hand design reviews to Iris.' },
    tasks: [
      task('FN-12', 'Finalise the brand palette', 'In progress', 'james'), task('FN-14', 'Write the launch note', 'To do', 'james'),
      task('FN-15', 'Prototype the plans page', 'To do', ''), task('FN-9', 'Review the offline sync spec', 'In review', 'james'),
    ],
    artifacts: [['brand-guide', 'Brand guide', 'Brand', 'james', 540, TEXT.brand1]],
    activity: [{ t: 540, who: 'james', text: 'published Brand guide v1' }],
  });
}

function seedWaymark() {
  return seedProject({
    id: WM, name: 'Waymark', letter: 'W', slug: 'waymark', owner: 'olivia', cloud: true, members: ['olivia', 'james'],
    bot: { name: 'Cairn', instructions: 'Answer from Waymark’s tasks, project knowledge and published artifacts. Ask before starting any session.', due: 'the 3 February release' },
    tasks: [
      task('WM-21', 'Redraw the trail difficulty icons', 'In progress', 'olivia'), task('WM-22', 'Check route exports on Android', 'To do', 'james'),
      task('WM-24', 'Write the 2.0 release notes', 'To do', ''), task('WM-19', 'Fix the elevation chart on small screens', 'In review', 'james'),
    ],
    artifacts: [['route-styles', 'Route style guide', 'Brand', 'olivia', 520, TEXT.routes]],
    activity: [{ t: 520, who: 'olivia', text: 'published Route style guide v1' }, { t: 505, who: 'james', text: 'moved WM-19 to In review' }],
  });
}

function seedPressbook() {
  return seedProject({
    id: PB, name: 'Pressbook', letter: 'P', slug: 'pressbook', owner: 'olivia',
    bot: { name: 'Quire', instructions: 'Answer from Pressbook’s tasks, project knowledge and published artifacts. Check the print checklist before suggesting layout changes.', due: 'the 14 March print deadline' },
    tasks: [
      task('PB-7', 'Replace the two low-resolution photos on page 8', 'In progress', 'olivia'), task('PB-8', 'Add the missing cover credit', 'To do', 'olivia'),
      task('PB-9', 'Fix the Studio visits index entry', 'To do', ''), task('PB-5', 'Approve the printer quote', 'In review', 'olivia'),
    ],
    artifacts: [['print-checklist', 'Print checklist', 'Launch', 'olivia', 515, TEXT.print]],
    activity: [{ t: 515, who: 'olivia', text: 'published Print checklist v1' }, { t: 498, who: 'olivia', text: 'moved PB-5 to In review' }],
  });
}

function seedLarder() {
  return seedProject({
    id: LD, name: 'Larder', letter: 'L', slug: 'larder', owner: 'james',
    bot: { name: 'Sorrel', instructions: 'Answer from Larder’s tasks, project knowledge and published artifacts. Keep recipe units as their author wrote them.', due: 'the 0.4 beta' },
    tasks: [
      task('LD-11', 'Import recipes from a pasted link', 'In progress', 'james'), task('LD-12', 'Show pantry weights in grams', 'To do', 'james'),
      task('LD-14', 'Design the empty shopping list', 'To do', ''), task('LD-9', 'Merge duplicate shopping list items', 'In review', 'james'),
    ],
    artifacts: [['import-spec', 'Recipe import spec', 'Launch', 'james', 480, TEXT.importSpec]],
    activity: [{ t: 480, who: 'james', text: 'published Recipe import spec v1' }, { t: 462, who: 'james', text: 'moved LD-9 to In review' }],
  });
}
