/** Find over a long chat does work in proportion to its text: not once per match, nor per match and message. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFindInChatStore } from '../find-in-chat-store';

const f = vi.hoisted(() => ({ messages: [] as object[], search: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) => select({ thread: { messages: f.messages } }),
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtrasSelector: () => undefined,
  useChatExtras: () => ({ state: { chatId: 'chat' }, canSearchHistory: true, searchHistory: f.search }),
}));
vi.mock('@/features/session-panel/activity-source', () => ({ ACTIVITY_JUMP_EVENT: 'jump' }));
import { DaemonFind } from '../DaemonFind';
import { FindBar } from '../FindBar';

const HITS = 2000;
/** Each sentence has one "e", and a different number. */
const sentence = (n: number) => `Row ${n} is odd. `;
const LINES = Array.from({ length: HITS }, (_, n) => `Point ${n} was met. `);
const REPLY = LINES.join('');

/** What a refresh asked of the chat's text and of the page. The test DOM lower-cases tag names too: those don't count. */
function watchWork() {
  const work = { lowered: 0, queries: 0, walks: 0 };
  const lower = String.prototype.toLowerCase;
  vi.spyOn(String.prototype, 'toLowerCase').mockImplementation(function (this: string) {
    if (/ (was met|is odd)\. /.test(String(this))) work.lowered += this.length;
    return lower.call(this);
  });
  const all = Element.prototype.querySelectorAll;
  vi.spyOn(Element.prototype, 'querySelectorAll').mockImplementation(function (this: Element, selector: string) {
    work.queries += 1;
    return all.call(this, selector);
  });
  const walker = document.createTreeWalker.bind(document);
  vi.spyOn(document, 'createTreeWalker').mockImplementation((...args) => ((work.walks += 1), walker(...args)));
  return work;
}

/** Types "e" over a page that draws `html`, and returns the listed results with the work that took. */
async function find(html = '') {
  render(
    <div data-testid="chat-thread">
      <div data-mf-chat-thread data-mf-chat-id="chat" dangerouslySetInnerHTML={{ __html: html }} />
      <FindBar />
      <DaemonFind />
    </div>,
  );
  const work = watchWork();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'e' } });
  const rows = await screen.findAllByTestId(/^chat-find-result-/);
  await act(async () => undefined);
  return { work, rows: rows.map((row) => row.textContent) };
}

beforeEach(() => {
  vi.stubGlobal('CSS', { highlights: new Map(), escape: (value: string) => value });
  vi.stubGlobal('Highlight', Set);
  useFindInChatStore.setState({ ...useFindInChatStore.getInitialState(), isOpen: true, query: '' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const inReply = Array.from({ length: HITS }, (_, occurrence) => ({
  containerId: 'big',
  itemId: 'big',
  occurrence,
  role: 'assistant',
}));

it.each([
  ['drawn', true],
  ['folded away', false],
])(
  'reads a very large reply a few times for its 2,000 matches when it is %s, and quotes the right one',
  async (_how, drawn) => {
    f.messages = [
      ...Array.from({ length: 3000 }, (_, n) => ({
        id: `m${n}`,
        role: 'assistant',
        content: [{ type: 'text', text: sentence(n) }],
      })),
      { id: 'big', role: 'assistant', content: [{ type: 'text', text: REPLY }] },
    ];
    f.search.mockResolvedValue({ total: HITS, matches: inReply });
    const lines = LINES.map((line) => `<b>${line}</b>`).join('');
    const { work, rows } = await find(
      drawn ? `<div data-message-id="big" data-search-item-id="big"><div data-text-part>${lines}</div></div>` : '',
    );
    expect(rows[rows.length - 1]).toContain(`Point ${HITS - 1} was met.`);
    expect(work.lowered / REPLY.length).toBeLessThan(10);
    expect(work.queries).toBeLessThan(60);
    expect(work.walks).toBeLessThan(30);
  },
);

const LINE_PX = 20;
const box = (top: number, bottom: number) => ({ top, bottom, height: bottom - top }) as DOMRect;

/** The n of the first or the last "Point n" in a text. */
const pointIn = (text: string, last = false) =>
  parseInt(text.slice((last ? text.lastIndexOf('Point ') : text.indexOf('Point ')) + 'Point '.length));
const lineOf = (range: Range) => pointIn((range.startContainer as Text).data.slice(0, range.startOffset), true);

/** Lays "Point n" out on line n of a chat that shows 30 lines, and counts how often a place is asked for. */
function layOut() {
  const asked = { count: 0 };
  const top = () => document.querySelector('[data-mf-chat-thread]')!.scrollTop;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    asked.count += 1;
    if (this.matches('[data-mf-chat-thread]')) return box(0, 30 * LINE_PX);
    const text = this.textContent ?? '';
    return box(pointIn(text) * LINE_PX - top(), (pointIn(text, true) + 1) * LINE_PX - top());
  });
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
    asked.count += 1;
    const line = lineOf(this);
    return box(line * LINE_PX - top(), (line + 1) * LINE_PX - top());
  });
  return asked;
}

const MANY = Array.from({ length: 12_000 }, (_, n) => `Point ${n} was met. `);
it.each([
  ['one long text', MANY.join('')],
  ['a paragraph each', MANY.map((line) => `<p>${line}</p>`).join('')],
])('paints the matches on screen and around it, of 12,000 in %s', async (_how, text) => {
  f.messages = [];
  f.search.mockResolvedValue({ total: MANY.length, matches: inReply, truncated: true });
  const asked = layOut();
  await find(`<div data-message-id="big" data-search-item-id="big"><div data-text-part>${text}</div></div>`);
  const painted = () => [...(CSS.highlights.get('mf-find-match') as unknown as Set<Range>)].map(lineOf);
  const lines = (from: number, to: number) => Array.from({ length: to - from }, (_, n) => from + n);
  expect(painted()).toEqual(lines(0, 45));

  asked.count = 0;
  const viewport = document.querySelector('[data-mf-chat-thread]')!;
  viewport.scrollTop = 6000 * LINE_PX;
  fireEvent.scroll(viewport);
  await waitFor(() => expect(painted()).toEqual(lines(5985, 6045)));
  if (!text.startsWith('<p>')) expect(asked.count).toBeLessThan(200);
});

it('looks at the listed results alone when thousands of messages match', async () => {
  f.messages = Array.from({ length: 3000 }, (_, n) => ({
    id: `m${n}`,
    role: 'assistant',
    content: [{ type: 'text', text: LINES[n % HITS] }],
  }));
  f.search.mockResolvedValue({
    total: HITS,
    matches: Array.from({ length: HITS }, (_, n) => ({
      containerId: `m${n}`,
      itemId: `m${n}`,
      occurrence: 0,
      role: 'assistant',
    })),
  });
  const { work, rows } = await find();
  expect(rows[rows.length - 1]).toContain(`Point ${HITS - 1} was met.`);
  expect(work.lowered).toBeLessThan(20_000);
  expect(work.queries).toBeLessThan(60);
});
