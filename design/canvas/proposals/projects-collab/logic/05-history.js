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

function savedSessions(who) {
  return HISTORY[who].map(([title, ask, reply, group, steps, next, answer, check, result, suggestion], i) => {
    const id = who + '-local-' + i;
    const t = [599, 572, 488, -60, -215, -3600][i];
    const messages = [];
    function add(role, text, summary, tools) {
      messages.push({ id: id + '-' + messages.length, who: role, text, t: (t + 4320) % 1440, acts: [], summary, tools });
    }
    add('me', ask);
    add('agent', reply, group, steps);
    if (next) { add('me', next); add('agent', answer, check, result); }
    return {
      id, title, owner: who, project: who === 'james' ? 'Fieldnotes' : 'Pressbook',
      kind: 'direct', worker: 'mac', status: 'idle', steps: [], draft: '', t, pinned: i === 0,
      messages, suggestion: suggestion || reply,
    };
  });
}
