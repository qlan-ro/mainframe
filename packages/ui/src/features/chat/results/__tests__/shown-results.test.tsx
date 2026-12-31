/** What a bot's chat draws of `result_show`. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getAttachment } from '@/lib/api/attachments';
import { onSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';
import { BotLookProvider } from '../../messages/bot/bot-look';
import { assistant, bash, plainList, prompt, stamps, text, TurnFixture } from '../../messages/turn/__tests__/fixtures';
import { NativeSessionNavigation } from '../../thread/native-session-navigation';

vi.mock('@/lib/api/attachments', async (original) => ({ ...(await original<object>()), getAttachment: vi.fn() }));

const picture = (id: string) => ({ name: id, mediaType: 'image/png', kind: 'image' as const, sizeBytes: 1, data: id });
const intents: SurfaceIntent[] = [];
const openSession = vi.fn();
let unsubscribe = () => {};
beforeEach(() => {
  intents.length = 0;
  openSession.mockClear();
  unsubscribe = onSurfaceIntent((intent) => void intents.push(intent));
  vi.mocked(getAttachment)
    .mockReset()
    .mockImplementation(async (_port, _chat, id) => picture(id));
});
afterEach(() => unsubscribe());

let roots = 0;
function show(args: object, result: object | string, more: object = {}) {
  const call = {
    ...bash('r1', ''),
    toolName: 'mcp__mainframe__result_show',
    args,
    result: typeof result === 'string' ? result : JSON.stringify(result),
    ...more,
  } as never;
  const turn = assistant([call, text('Here it is.')], 'a', {
    stamps: stamps('q', ['work', 'answer'], { facts: { end: 'finished' } }),
  });
  render(
    <TooltipProvider>
      <DaemonPortProvider port={1}>
        <NativeSessionNavigation.Provider value={openSession}>
          <BotLookProvider chatId="c" name="Coordinator">
            <TurnFixture
              rootId={`shown-${++roots}`}
              messages={[prompt('How did it go?', 'q'), turn]}
              scroll={plainList()}
            />
          </BotLookProvider>
        </NativeSessionNavigation.Provider>
      </DaemonPortProvider>
    </TooltipProvider>,
  );
}

const change = {
  kind: 'change',
  chatId: 'filters',
  before: 'b.png',
  after: 'a.png',
  prUrl: 'https://github.com/acme/larder/pull/7',
};
const kept = { shown: 'change', pictures: { chatId: 'origin', before: 'p1', after: 'p2' } };

it('stands under the answer, though the assistant called it first', () => {
  show(
    {
      kind: 'chart',
      title: 'T',
      points: [
        { label: 'Mon', value: 1 },
        { label: 'Tue', value: 2 },
      ],
    },
    { shown: 'chart' },
  );
  const follows = screen.getByText('Here it is.').compareDocumentPosition(screen.getByTestId('shown-result-r1'));
  expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('opens a picture large, and the arrows go between before and after', async () => {
  const user = userEvent.setup();
  show(change, kept);
  await user.click(await screen.findByRole('button', { name: 'View the before picture full size' }));
  const viewer = screen.getByRole('dialog');
  expect(within(viewer).getByRole('img')).toHaveAttribute('src', 'data:image/png;base64,p1');
  expect(viewer).toHaveTextContent('Before');

  await user.keyboard('{ArrowRight}');
  expect(within(viewer).getByRole('img')).toHaveAttribute('src', 'data:image/png;base64,p2');
  expect(viewer).toHaveTextContent('After');
  expect(viewer).not.toHaveTextContent('2 / 2');
  // A forked chat reads them from the chat that kept them.
  expect(vi.mocked(getAttachment).mock.calls.map(([, chatId]) => chatId)).toEqual(['origin', 'origin']);
});

it('opens the pull request and the session of a change', async () => {
  const user = userEvent.setup();
  show(change, kept);
  await user.click(screen.getByRole('button', { name: 'Open session' }));
  expect(openSession).toHaveBeenCalledWith('filters', 'task');
  const openPr = screen.getByRole('button', { name: 'Open PR on github.com' });
  await user.hover(openPr);
  expect(await screen.findByRole('tooltip')).toHaveTextContent(change.prUrl);
  await user.click(openPr);
  expect(intents).toContainEqual(expect.objectContaining({ url: change.prUrl }));
});

it('loads a picture again after it failed', async () => {
  vi.mocked(getAttachment).mockRejectedValueOnce(new Error('offline'));
  const user = userEvent.setup();
  show(change, kept);
  await user.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'View the before picture full size' })).toBeVisible();
});

it('ranks findings worst first, shows five, and opens the code line in the session’s folder', async () => {
  const user = userEvent.setup();
  const severities = ['low', 'medium', 'high', 'low', 'low', 'high', 'low'];
  const findings = severities.map((severity, index) => ({
    severity,
    text: `Finding ${index}`,
    path: 'src/queue.ts',
    line: index + 1,
  }));
  show({ kind: 'findings', chatId: 'review', findings }, { shown: 'findings', folder: '/work/larder' });
  const order = () => screen.getAllByText(/^Finding \d$/).map((cell) => cell.textContent!.slice(-1));
  expect(order()).toEqual(['2', '5', '1', '0', '3']);
  expect(screen.getAllByRole('img', { name: 'high severity' })).toHaveLength(2);

  await user.click(screen.getByRole('button', { name: 'Show all 7' }));
  expect(order()).toEqual(['2', '5', '1', '0', '3', '4', '6']);
  await user.click(screen.getByRole('link', { name: 'queue.ts:3' }));
  expect(intents).toEqual([
    expect.objectContaining({ type: 'open-file', path: '/work/larder/src/queue.ts', line: 2, character: 0 }),
  ]);
});

it('names the places as plain text once the session’s folder is gone', () => {
  const findings = [{ severity: 'low', text: 'Stale copy', path: 'src/queue.ts', line: 3 }];
  show({ kind: 'findings', chatId: 'review', findings }, { shown: 'findings', folder: null });
  expect(screen.getByText('src/queue.ts:3')).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();
});

it('reads a chart out as its title and every value', () => {
  const points = [
    { label: '28 Dec', value: 330, text: '5m 30s' },
    { label: '4 Jan', value: 370, text: '6m 10s' },
  ];
  show({ kind: 'chart', title: 'Test time', points }, { shown: 'chart' });
  const chart = screen.getByRole('figure', { name: 'Test time' });
  expect(
    within(chart)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['28 Dec: 5m 30s', '4 Jan: 6m 10s']);
});

it('leaves a refused result among the steps', () => {
  show(change, 'b.png: larger than 5 MB', { isError: true });
  expect(screen.queryByTestId('shown-result-r1')).toBeNull();
  expect(screen.getByRole('button', { name: 'See 1 step' })).toBeInTheDocument();
});
