// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const chat = (file: string) => read(`../../features/chat/${file}`);

it('uses the prototype inks in both themes', () => {
  const css = chat('transcript.css');
  const globals = read('../globals.css');
  const domain = read('../domain-tokens.css');
  expect(css).toContain('--mf-tr-ok: var(--success);');
  expect(css).toContain('--mf-tr-del: var(--red);');
  expect(globals.match(/--success: (#[a-f0-9]+);/g)).toEqual(['--success: #1d7a46;', '--success: #4cc38a;']);
  expect(domain.match(/--red: (#[a-f0-9]+);/g)).toEqual(['--red: #c0392b;', '--red: #ff7b6e;']);
});

it('matches the frame, work header, and marker geometry', () => {
  const header = chat('messages/turn/WorkHeader.tsx');
  // The record is Trace's turn level (T1h, #471): a 28 px line around Trace's trigger, with no frame of its own.
  expect(header).toMatch(
    /<div(?: data-transcript-work-line)? className="flex min-h-7 [^"]*">\s*<TraceCollapsibleTrigger/,
  );
  expect(header).not.toMatch(/rounded-\[7px\]/);
  const table = chat('parts/markdown-table.tsx');
  expect(table).toContain('mf-tr-table');
  expect(table).toContain('text-sm/5');
  expect(table.match(/px-3 py-\[7px\]/g)).toHaveLength(2);
  // On Trace (#471) the pill keeps its geometry and its words are the TraceLine inside it.
  const pill = chat('tools/markers/MarkerPill.tsx');
  expect(pill).toMatch(/h-6\.5 .*rounded-\[13px\].*px-\[11px\]/);
  expect(pill).toMatch(/<TraceLine[^>]*className="mf-tr-marker-label /);
});

it('records the prototype markdown choices in T1b', () => {
  const decisions = read('../../../../../design/redesign/DECISIONS.md');
  const t1b = decisions.split('\n').find((line) => line.startsWith('| T1b |'));
  expect(t1b).toContain('List markers, upright quotes, unstriped tables and code language labels as written');
});
