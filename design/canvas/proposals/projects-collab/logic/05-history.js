const HISTORY = {
  james: [
    ['Offline sync', 'What happens if I change a note offline and someone else edits it too?',
      'You keep your local copy. When you reconnect, the server compares the version you started from with the latest saved version. If both versions changed, you get a comparison before anything is overwritten.',
      'Read 2 files', ['Read sync/merge.ts', 'Read docs/offline.md'],
      'Check that cancelling the comparison keeps my draft.',
      'The draft survives Cancel. It also survives closing the notebook and reopening it offline. All 12 sync tests passed.',
      'Ran 1 command', ['pnpm test sync/merge.spec.ts   ·   exit 0'], 'I’d add a test for a second edit arriving while the comparison is open.'],
    ['Brand palette', 'Check the colours in our brand guide.', 'Moss green is the action colour. The guide still needs a colour for warnings.'],
    ['Launch checklist', 'What is left before launch?', 'Review the sync spec, approve the launch note and export the final logo.'],
    ['Notebook search', 'Can I find a note by tag?', 'Yes. Select a tag in the notebook to filter the list. The filter also works offline.'],
    ['Compare plans', 'Which plan allows shared notebooks?', 'The team plan includes shared notebooks. The personal plan keeps notebooks private.'],
    ['Map downloads', 'How do I keep a map for a field visit?', 'Open the map while online and select Save area. The saved area remains available without a connection.'],
  ],
  olivia: [
    ['Spring catalogue', 'Check the spring catalogue against the printer’s requirements.',
      'The cover and all 24 pages have the required 3 mm bleed. Two photographs on page 8 are below the printer’s 300 dpi minimum.',
      'Read 2 files', ['Read print/requirements.md', 'Read exports/preflight.txt'],
      'Do we have higher resolution originals?',
      'Yes. Both originals are in the March shoot folder. At the current crop they print at 342 and 328 dpi. The captions and page layout can stay as they are.',
      'Searched 1 folder', ['Searched photos/march for the two image names'], 'Replace the two linked files on page 8, then run preflight again.'],
    ['Photo credits', 'Are the credits complete?', 'The cover credit is missing. All the photographs inside the catalogue have credits.'],
    ['Printer quotes', 'Compare both print estimates.', 'The first quote includes delivery. The second saves £45 if you collect the boxes.'],
    ['Export moodboard', 'What format should I send?', 'Use a single PDF for review and keep the original images in the project folder.'],
    ['Cover options', 'Which cover has more room for the title?', 'The second cover has more space above the photograph and fits a two-line title.'],
    ['Index proof', 'Find the incorrect page reference.', 'The index points to page 18 for Studio visits. The section begins on page 20.'],
  ],
};

const EXTRA = {
  james: [
    ['Waymark', 540, 'Elevation chart', 'The elevation chart overlaps its legend on small phones. Can you find out why?',
      'The chart has a fixed width of 360 px. On narrower screens the legend wraps under the axis labels. Using the container width fixes it.',
      'Read 2 files', ['Read charts/elevation.tsx', 'Read charts/legend.tsx'],
      'Make the change and check the smallest screen.',
      'The chart now fills its container. The legend stays on one line at 320 px and all 9 chart tests pass.',
      'Ran 1 command', ['pnpm test charts   ·   exit 0'], 'I’d also check the chart in landscape.'],
    ['Waymark', -120, 'GPX export', 'Do exported routes keep their waypoints?', 'Yes. Each waypoint keeps its name and elevation in the GPX file. Notes are not exported.'],
    ['Larder', 470, 'Recipe import', 'Can Larder import a recipe from a pasted link?',
      'Not yet. The importer reads plain text only. A link needs a fetch step and a parser for recipe markup.',
      'Read 1 file', ['Read import/text.ts'],
      'What would the smallest version look like?',
      'Fetch the page, read its recipe metadata and fall back to plain text when there is none. That is one new module and 3 tests.'],
    ['Larder', -90, 'Shopping list', 'Merge duplicate items on the shopping list.', 'Done. Items with the same name and unit now combine, so two 200 g butter lines become one 400 g line.'],
    ['Larder', -2000, 'Pantry units', 'Why does flour show in both cups and grams?', 'Each recipe keeps its own units. The pantry converts to grams only when a recipe gives a weight.'],
  ],
  olivia: [
    ['Waymark', 560, 'Difficulty icons', 'Do the new difficulty icons still read at 16 px?',
      'The circle and square read clearly at 16 px. The diamond loses its outline below 20 px, so the small version needs a 2 px stroke.',
      'Read 1 file', ['Read icons/difficulty.svg'], '', '', '', '', 'Thicken the diamond stroke in the 16 px version, then compare it with the other two.'],
    ['Waymark', -400, 'Trail colours', 'Which colour marks seasonal paths?', 'Seasonal paths use a dashed line in the trail’s own colour. The style guide gives them no separate colour.'],
  ],
};

function buildSession(who, i, project, t, row) {
  const [title, ask, reply, group, steps, next, answer, check, result, suggestion] = row;
  const id = who + '-local-' + i;
  const messages = [];
  function add(role, text, summary, tools) {
    messages.push({ id: id + '-' + messages.length, who: role, text, t: (t + 4320) % 1440, acts: [], summary, tools });
  }
  add('me', ask);
  add('agent', reply, group, steps);
  if (next) { add('me', next); add('agent', answer, check, result); }
  return {
    id, title, owner: who, project, kind: 'direct', worker: 'mac', status: 'idle', steps: [], draft: '', t, pinned: i === 0,
    messages, suggestion: suggestion || reply,
  };
}

function savedSessions(who) {
  const home = who === 'james' ? 'Fieldnotes' : 'Pressbook';
  const base = HISTORY[who].map((row, i) => buildSession(who, i, home, [599, 572, 488, -60, -215, -3600][i], row));
  return base.concat(EXTRA[who].map(([project, t, ...row], i) => buildSession(who, base.length + i, project, t, row)));
}
