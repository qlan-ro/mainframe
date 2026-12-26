/** Find through the daemon's history search, which also knows the messages that are not loaded. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { HistorySearchResult } from '@qlan-ro/mainframe-types';
import { useUiPrefs } from '@/store/ui-prefs';
import { formatClock } from '@/lib/format-clock';
import { useFindInChatStore } from '../find-in-chat-store';

const f = vi.hoisted(() => ({ messages: [] as object[], load: vi.fn(), search: vi.fn(), canSearch: true }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) => select({ thread: { messages: f.messages } }),
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    state: { chatId: 'chat' },
    canSearchHistory: f.canSearch,
    searchHistory: f.search,
    loadEarlier: f.load,
  }),
}));
vi.mock('@/features/session-panel/activity-source', () => ({ ACTIVITY_JUMP_EVENT: 'jump' }));
import { DaemonFind } from '../DaemonFind';
import { FindBar } from '../FindBar';

const find = () => useFindInChatStore.getState();
const result = (itemId: string, total: number, containerId = itemId): HistorySearchResult => ({
  total,
  matches: [{ containerId, itemId, occurrence: 0, role: 'assistant' }],
});
const ui = (
  <>
    <FindBar />
    <DaemonFind />
  </>
);

/** Puts a message in the chat column, as if its window had loaded. */
function mountMessage(id: string, itemId = id) {
  const column = document.createElement('div');
  column.dataset.chatColumn = '';
  column.innerHTML = `<div data-mf-chat-thread data-mf-chat-id="chat">
    <div data-message-id="${id}" data-search-item-id="${itemId}"><div data-text-part>needle</div></div></div>`;
  document.body.append(column);
}

const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top }) as DOMRect;

beforeEach(() => {
  f.search.mockReset().mockResolvedValue(result('old', 57));
  f.load.mockReset();
  f.messages = [{ id: 'tail' }];
  f.canSearch = true;
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
  useFindInChatStore.setState({ ...useFindInChatStore.getInitialState(), isOpen: true, query: 'needle' });
});
afterEach(() => {
  document.querySelector('[data-chat-column]')?.remove();
  vi.restoreAllMocks();
});

// The virtualized list is asked again once the row has mounted; the rows of the plain list are all real.
it.each([
  ['virtualized', 2],
  ['plain', 1],
] as const)('shows the exact total, and loads a match only when stepping to it (%s list)', async (list, jumps) => {
  useUiPrefs.setState({ transcriptScroller: list });
  const onJump = vi.fn();
  window.addEventListener('jump', onJump);
  f.load.mockImplementation(async () => (mountMessage('old'), true));
  render(ui);
  expect(await screen.findByText('57 of 57')).toBeInTheDocument();
  expect(f.load).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('thread-find-next'));
  await waitFor(() => expect(onJump).toHaveBeenCalledTimes(jumps));
  await waitFor(() => expect(find().loading).toBe(false));
  window.removeEventListener('jump', onJump);
  expect(onJump).toHaveBeenCalledTimes(jumps);
  expect(f.load.mock.calls).toEqual([['old']]);
});

it('scrolls to the matching words of a reply that is taller than the screen', async () => {
  f.load.mockResolvedValue(true);
  mountMessage('old');
  const viewport = document.querySelector<HTMLElement>('[data-mf-chat-thread]')!;
  viewport.scrollTop = 5000;
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(100, 700));
  // The reply starts 4,000 px above the screen, and the word is near its start.
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(rect(-3910, -3890));
  render(ui);
  await waitFor(() => expect(find().serverTotal).toBe(57));
  fireEvent.click(screen.getByTestId('thread-find-next'));
  await waitFor(() => expect(viewport.scrollTop).toBe(700));
});

it('loads a missing item even when its partial container is already visible', async () => {
  mountMessage('partial', 'tail');
  f.search.mockResolvedValue(result('earlier-prose', 1, 'partial'));
  f.load.mockResolvedValue(true);
  render(ui);
  await waitFor(() => expect(find().serverTotal).toBe(1));
  fireEvent.click(screen.getByTestId('thread-find-next'));
  await waitFor(() => expect(f.load).toHaveBeenCalledWith('earlier-prose'));
});

it('discards a reply for an older query when responses arrive out of order', async () => {
  let reply!: (value: HistorySearchResult) => void;
  f.search.mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
  render(<DaemonFind />);
  await waitFor(() => expect(f.search).toHaveBeenCalledTimes(1));
  act(() => find().setQuery('new query'));
  await waitFor(() => expect(find().serverTotal).toBe(57));
  await act(async () => reply(result('stale', 999)));
  expect(find()).toMatchObject({ serverTotal: 57, matches: [{ messageId: 'old' }] });
});

it('searches again after a live edit, but not after an earlier page that keeps the held messages', async () => {
  const view = render(<DaemonFind />);
  await waitFor(() => expect(f.search).toHaveBeenCalledTimes(1));
  f.messages = [{ id: 'earlier' }, ...f.messages];
  view.rerender(<DaemonFind />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(f.search).toHaveBeenCalledTimes(1);
  f.messages = [f.messages[0]!, { id: 'tail', text: 'new token' }];
  view.rerender(<DaemonFind />);
  await waitFor(() => expect(f.search).toHaveBeenCalledTimes(2));
});

it('says that search needs a newer daemon on the plain list, which has no in-page find', async () => {
  useUiPrefs.setState({ transcriptScroller: 'plain' });
  f.canSearch = false;
  render(ui);
  expect(await screen.findByRole('alert')).toHaveTextContent('Search needs a newer daemon');
  expect(f.search).not.toHaveBeenCalled();
});

const apples = (total: number): HistorySearchResult => ({
  total,
  matches: ['first', 'second', 'third']
    .slice(0, total)
    .map((itemId) => ({ containerId: itemId, itemId, occurrence: 0, role: 'assistant' })),
});

it.each([
  {
    name: 'first shows the counted match when it is out of sight',
    at: rect(-300, -280),
    positions: ['3 of 3', '1 of 3'],
  },
  { name: 'first shows the counted match when its turn is folded', at: null, positions: ['3 of 3', '1 of 3'] },
  { name: 'goes on from the counted match when it is on screen', at: rect(300, 320), positions: ['1 of 3', '2 of 3'] },
])('Enter $name', async ({ at, positions }) => {
  mountMessage('third');
  if (!at) document.querySelector('[data-text-part]')!.textContent = 'Worked for 3s';
  vi.spyOn(document.querySelector('[data-mf-chat-thread]')!, 'getBoundingClientRect').mockReturnValue(rect(-10, 600));
  if (at) vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(at);
  f.search.mockResolvedValue(apples(3));
  f.load.mockResolvedValue(true);
  render(ui);
  expect(await screen.findByText('3 of 3')).toBeInTheDocument();
  for (const position of positions) {
    fireEvent.keyDown(screen.getByTestId('thread-find-input'), { key: 'Enter' });
    expect(screen.getByText(position)).toBeInTheDocument();
    const shown = ['first', 'second', 'third'][Number(position[0]) - 1];
    await waitFor(() => expect(f.load).toHaveBeenLastCalledWith(shown));
  }
});

it('Enter first shows a counted match that is cut off behind Read more', async () => {
  mountMessage('third');
  const viewport = document.querySelector<HTMLElement>('[data-mf-chat-thread]')!;
  const clamped = viewport.querySelector<HTMLElement>('[data-text-part]')!;
  clamped.dataset.clamp = '';
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(0, 600));
  vi.spyOn(clamped, 'getBoundingClientRect').mockReturnValue(rect(100, 188));
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(rect(300, 320));
  f.search.mockResolvedValue(apples(3));
  f.load.mockResolvedValue(true);
  render(ui);
  expect(await screen.findByText('3 of 3')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByTestId('thread-find-input'), { key: 'Enter' });
  expect(screen.getByText('3 of 3')).toBeInTheDocument();
});

it('Enter goes on from a counted match that is on screen in the row standing for its message', async () => {
  mountMessage('third');
  const viewport = document.querySelector<HTMLElement>('[data-mf-chat-thread]')!;
  const absorbed = viewport.querySelector<HTMLElement>('[data-message-id]')!;
  absorbed.dataset.absorbedBy = 'call';
  absorbed.textContent = '';
  viewport.insertAdjacentHTML('beforeend', '<div data-find-row="third">needle</div>');
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(0, 600));
  vi.spyOn(viewport.querySelector('[data-find-row]')!, 'getBoundingClientRect').mockReturnValue(rect(300, 320));
  f.search.mockResolvedValue(apples(3));
  f.load.mockResolvedValue(true);
  render(ui);
  expect(await screen.findByText('3 of 3')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByTestId('thread-find-input'), { key: 'Enter' });
  expect(screen.getByText('1 of 3')).toBeInTheDocument();
});

it.each([
  { name: 'the same count', position: 1, total: 2, shown: '1 of 2' },
  { name: 'a lost match', position: 3, total: 2, shown: '2 of 2' },
  { name: 'no matches left', position: 1, total: 0, shown: 'No results in messages' },
])('a restarted page lands back on the replayed position with $name', async ({ position, total, shown }) => {
  useFindInChatStore.setState(useFindInChatStore.getInitialState());
  f.search.mockResolvedValue(apples(total));
  f.load.mockResolvedValue(true);
  render(ui);
  act(() => find().replay('apples', position));
  await waitFor(() => expect(find()).toMatchObject({ serverTotal: total, pendingPosition: null }));
  expect(screen.getByText(shown)).toBeInTheDocument();
  if (total > 0) await waitFor(() => expect(f.load).toHaveBeenCalledWith(find().matches[find().activeIndex]!.itemId));
});

it('lets typing replace a replayed position before the page answers', async () => {
  useFindInChatStore.setState(useFindInChatStore.getInitialState());
  f.search.mockResolvedValue(apples(2));
  render(ui);
  act(() => find().replay('apples', 1));
  act(() => find().setQuery('apple'));
  expect(await screen.findByText('2 of 2')).toBeInTheDocument();
  expect(f.load).not.toHaveBeenCalled();
});

/** Types the query, which is what lists the matches. */
async function list(query: string) {
  useFindInChatStore.setState({ query: '' });
  render(
    <div data-testid="chat-thread">
      <div data-mf-chat-thread data-mf-chat-id="chat">
        <div data-message-id="drawn" data-search-item-id="drawn">
          <div data-text-part>
            <p>Run the whole suite again.</p>
            <p>A needle here, and a needle there.</p>
          </div>
        </div>
      </div>
      {ui}
    </div>,
  );
  fireEvent.change(screen.getByTestId('thread-find-input'), { target: { value: query } });
  return screen.findByTestId('chat-find-results');
}

it('lists who said each match, when, and the words around it, whether or not the page draws its message', async () => {
  const said = (itemId: string, text: string) => ({ type: 'text', text, providerMetadata: { mainframe: { itemId } } });
  const folded = [said('one', 'A needle first.'), said('two', 'Threaded the\nneedle, then a needle')];
  f.messages = [
    { id: 'drawn', role: 'assistant', content: [] },
    { id: 'folded', role: 'assistant', content: folded },
  ];
  const reply = { containerId: 'drawn', itemId: 'drawn', role: 'assistant', timestamp: '2026-07-04T09:13:00' };
  const words = { snippet: '…a needle, a Needle', snippetAt: 13 };
  f.search.mockResolvedValue({
    total: 4,
    matches: [
      { containerId: 'far', itemId: 'far', occurrence: 0, role: 'user', timestamp: '2026-07-04T09:12:00', ...words },
      { containerId: 'folded', itemId: 'two', occurrence: 1, role: 'assistant' },
      { ...reply, occurrence: 0 },
      { ...reply, occurrence: 1 },
    ],
  });
  await list('needle');
  const [asked, replied] = [12, 13].map((minute) => formatClock(new Date(2026, 6, 4, 9, minute)));
  const rows = screen.getAllByTestId(/^chat-find-result-/);
  expect(rows.map((row) => row.textContent)).toEqual([
    `You…a needle, a Needle${asked}`,
    'AgentThreaded the needle, then a needle',
    `AgentRun the whole suite again. A needle here, and a needle there.${replied}`,
    `Agent…suite again. A needle here, and a needle there.${replied}`,
  ]);
  const before = (row: HTMLElement) => row.querySelector('mark')!.previousSibling!.textContent;
  expect(rows.map((row) => row.querySelector('mark')!.textContent)).toEqual(['Needle', 'needle', 'needle', 'needle']);
  expect(before(rows[0]!)).toBe('…a needle, a ');
  expect(before(rows[1]!)).toMatch(/then a $/);
  expect(before(rows[3]!)).toMatch(/and a $/);
});

it.each([
  ['its reply also matches where nothing is drawn, such as a link’s address', 'needle', 'needle'],
  ['a letter before it grows in lower case', 'İ cat!', 'cat'],
])('marks the drawn word when %s', async (_when, text, word) => {
  const marked = new Map<string, Set<Range>>();
  vi.stubGlobal('CSS', { ...globalThis.CSS, highlights: marked, escape: (value: string) => value });
  vi.stubGlobal('Highlight', Set);
  onTestFinished(() => void vi.unstubAllGlobals());
  mountMessage('third');
  document.querySelector('[data-text-part]')!.textContent = text;
  find().setQuery(word);
  f.search.mockResolvedValue({
    total: 2,
    matches: [0, 1].map((occurrence) => ({ containerId: 'third', itemId: 'third', occurrence })),
  });
  f.load.mockResolvedValue(true);
  render(ui);
  await waitFor(() => expect([...(marked.get('mf-find-active') ?? [])].map(String)).toEqual([word]));
  expect(document.querySelector<HTMLElement>('[data-message-id="third"]')!.style.outline).toBe('');
});
