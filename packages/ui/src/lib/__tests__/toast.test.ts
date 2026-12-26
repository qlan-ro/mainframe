// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { openSessionById } from '@/lib/session-nav';
import { useToastDetails } from '@/store/toast-details';
import { mfToast } from '../toast';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: vi.fn() }));

/** Every raise so far through one sonner method, as its title and options. */
const raised = (method: 'success' | 'error' | 'warning' | 'info') =>
  (toast[method] as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([title, opts]) => ({ title, ...opts }));

beforeEach(() => {
  vi.clearAllMocks();
  useToastDetails.setState({ payload: null });
});

it.each([
  ['error', 'error', true],
  ['permission', 'warning', true],
  ['success', 'success', false],
] as const)('%s toasts use sonner’s %s; persistent with a close button: %s', (type, method, persistent) => {
  mfToast[type]('Push failed');
  mfToast[type]('Push failed');
  const [first, second] = raised(method);
  expect(first).toMatchObject({ title: 'Push failed', id: expect.any(String), closeButton: persistent });
  expect(first!.duration === Infinity).toBe(persistent);
  expect([first!.action, first!.cancel]).toEqual([undefined, undefined]);
  expect(second!.id).not.toBe(first!.id);
});

it('offers Open session for a chat unless the caller brings its own action', () => {
  const retry = { label: 'Retry', onClick: vi.fn() };
  mfToast.info('Turn finished', { chatId: 'chat-1' });
  mfToast.info('Turn finished', { chatId: 'chat-1', action: retry });
  const [session, custom] = raised('info');
  expect(session!.action.label).toBe('Open session');
  session!.action.onClick();
  expect(openSessionById).toHaveBeenCalledExactlyOnceWith('chat-1');
  expect(custom!.action).toEqual(retry);
});

it('keeps a request toast until its owner dismisses it by id', () => {
  mfToast.request({ id: 'req-1', tone: 'warning', title: 'Tool Request · a', body: 'body' });
  expect(raised('warning')).toEqual([
    {
      title: 'Tool Request · a',
      id: 'req-1',
      description: 'body',
      duration: Infinity,
      dismissible: false,
      closeButton: false,
    },
  ]);
  mfToast.dismiss('req-1');
  expect(toast.dismiss).toHaveBeenCalledWith('req-1');
});

it.each([
  ['re-raises an overflowing description once, with its text', 100, undefined, 2, 'long text'],
  ['never replaces the caller’s details', 100, 'stack trace', 1, 'stack trace'],
  ['adds nothing when the description fits', 20, undefined, 1, undefined],
])('Details button: %s', (_name, scrollHeight, details, raises, parked) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
  mfToast.error('Agent Error', { description: 'long text', details });
  render(raised('error')[0]!.description);

  const toasts = raised('error');
  const button = toasts[toasts.length - 1]!.cancel;
  expect(toasts.map(({ id }) => id)).toEqual(Array(raises).fill(toasts[0]!.id));
  expect(button?.label).toBe(parked && 'Details');
  button?.onClick();
  expect(useToastDetails.getState().payload).toEqual(
    parked ? { title: 'Agent Error', description: 'long text', details: parked } : null,
  );
});

it.each([
  [
    'Push rejected: ! [rejected] main -> main (non-fast-forward)\nerror: failed to push',
    'Couldn’t push main',
    'The remote has newer commits.',
  ],
  ['Command failed: git pull\nfatal: Authentication failed', 'Couldn’t pull', 'Git couldn’t sign in to the remote.'],
  ['Failed to start "dev": spawn pnpm ENOENT', 'Couldn’t start dev', 'The command pnpm wasn’t found.'],
  ['Failed to start "dev": Port 5357 is already in use.', 'Couldn’t start dev', 'Port 5357 is already in use.'],
  ['Failed to start "api": Unknown failure\ntrace', 'Couldn’t start api', 'Unknown failure'],
])('keeps the output behind Details for %s', (raw, title, reason) => {
  mfToast.error(raw);
  const notice = raised('error')[0]!;
  expect(notice.title).toBe(title);
  expect(render(notice.description).container.textContent).toBe(reason);
  notice.cancel.onClick();
  expect(useToastDetails.getState().payload?.details).toContain(raw.split(': ').slice(1).join(': '));
});
