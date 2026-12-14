/** Which model the composer shows, whatever order a pick's response, the broadcasts and the re-reads arrive in. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { getChat } from '../../../../lib/api/chats';
import { getActiveDaemon, setActiveDaemon } from '../../../../lib/daemon/active-daemon';
import { CHAT_ID, PORT, makeChat, makeController } from './acp-test-kit';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

function setup() {
  const { ctrl, ws } = makeController();
  ctrl.subscribeLive();
  vi.mocked(getChat).mockClear();
  const broadcast = (overrides: Partial<Chat>) => ws.pushEvent({ type: 'chat.updated', chat: makeChat(overrides) });
  return { ctrl, broadcast, config: () => ctrl.getState().chatConfig };
}

beforeEach(() => {
  vi.mocked(getChat).mockReset();
});

it('takes the last broadcast, whatever its timestamp', () => {
  const { broadcast, config } = setup();
  broadcast({ model: 'sonnet', updatedAt: '2026-11-25T18:01:00.000Z' });
  broadcast({ model: 'opus', updatedAt: '2026-11-25T18:00:00.000Z' });
  expect(config()?.model).toBe('opus');
  broadcast({ model: 'haiku', updatedAt: '2026-11-25T18:00:00.000Z' });
  expect(config()?.model).toBe('haiku');
});

it.each<{ what: string; during?: Partial<Chat>; answer?: Partial<Chat>; duringReRead?: Partial<Chat>; plan?: boolean }>(
  [
    { what: 'the response when no broadcast came', plan: false },
    { what: 'the response after a broadcast for another chat', during: { id: 'other', model: 'haiku' }, plan: false },
    { what: 'a re-read after a broadcast of the pick', during: { model: 'opus' }, plan: true },
    { what: 'a re-read after a broadcast of the old model', during: { model: 'sonnet' }, plan: true },
    { what: 'a re-read when the response names another chat', answer: { id: 'other' }, plan: true },
    { what: 'a broadcast that comes during the re-read', during: {}, duringReRead: { model: 'haiku' } },
  ],
)('shows $what', async ({ during, answer, duringReRead, plan }) => {
  const { ctrl, broadcast, config } = setup();
  broadcast({ model: 'sonnet' });
  vi.mocked(getChat).mockImplementation(async () => {
    if (duringReRead) broadcast(duringReRead);
    return makeChat({ model: 'opus', planMode: true });
  });

  await ctrl.reconcileModelResponse(CHAT_ID, async () => {
    if (during) broadcast(during);
    return makeChat({ model: 'opus', planMode: false, ...answer });
  });

  expect(config()).toEqual(makeChat(duringReRead ?? { model: 'opus', planMode: plan }));
  expect(vi.mocked(getChat).mock.calls).toEqual(plan === false ? [] : [[PORT, CHAT_ID]]);
});

it('keeps the model when the re-read names another chat, or the active daemon changed meanwhile', async () => {
  const { ctrl, broadcast, config } = setup();
  broadcast({ model: 'sonnet' });
  vi.mocked(getChat).mockResolvedValueOnce(makeChat({ id: 'other', model: 'opus' }));
  await expect(ctrl.reconcileModelResponse(CHAT_ID, async () => undefined)).rejects.toThrow();
  expect(config()?.model).toBe('sonnet');
  expect(getChat).toHaveBeenCalledOnce();

  const daemon = getActiveDaemon();
  const accepted = vi.fn();
  try {
    await ctrl.reconcileModelResponse(
      CHAT_ID,
      async () => {
        setActiveDaemon({ ...daemon, id: 'other' });
        return makeChat({ model: 'opus' });
      },
      accepted,
    );
  } finally {
    setActiveDaemon(daemon);
  }
  expect(accepted).not.toHaveBeenCalled();
  expect(config()?.model).toBe('sonnet');
  expect(getChat).toHaveBeenCalledOnce();
});

/** Two picks in flight at once, with no broadcasts; `done` resolves to how the request went. */
function twoPicks({ ctrl }: ReturnType<typeof setup>) {
  const start = (model: string) => {
    let accept!: () => void;
    let refuse!: () => void;
    const request = new Promise<Chat>((resolve, reject) => {
      accept = () => resolve(makeChat({ model }));
      refuse = () => reject(new Error('refused'));
    });
    const accepted = vi.fn();
    const reconciled = ctrl.reconcileModelResponse(CHAT_ID, () => request, accepted);
    return {
      accept,
      refuse,
      accepted,
      done: reconciled.then(
        () => 'accepted',
        (error: Error) => error.message,
      ),
    };
  };
  return { older: start('opus'), newer: start('haiku') };
}

it.each([
  ['accepted', 'accept', 'haiku', 'haiku'],
  ['refused', 'refuse', undefined, 'opus'],
] as const)(
  'asks the daemon on a late response to the older pick, once the newer was %s',
  async (outcome, settle, before, after) => {
    const rig = setup();
    const { older, newer } = twoPicks(rig);
    newer[settle]();
    expect(await newer.done).toBe(outcome);
    expect(rig.config()?.model).toBe(before);

    vi.mocked(getChat).mockResolvedValueOnce(makeChat({ model: after }));
    older.accept();
    await older.done;
    expect(rig.config()?.model).toBe(after);
    expect(older.accepted).not.toHaveBeenCalled();
    expect(newer.accepted).toHaveBeenCalledTimes(outcome === 'accepted' ? 1 : 0);
  },
);

it.each(['older', 'newer'])('the re-read for the newer pick wins when the %s pick’s answers first', async (first) => {
  const rig = setup();
  const { older, newer } = twoPicks(rig);
  const answers: Array<(chat: Chat) => void> = [];
  vi.mocked(getChat).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  older.accept();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  newer.accept();
  await vi.waitFor(() => expect(answers).toHaveLength(2));

  const replies = [() => answers[0]!(makeChat({ model: 'opus' })), () => answers[1]!(makeChat({ model: 'haiku' }))];
  if (first === 'newer') replies.reverse();
  for (const reply of replies) reply();
  await Promise.all([older.done, newer.done]);
  expect(rig.config()?.model).toBe('haiku');
});
