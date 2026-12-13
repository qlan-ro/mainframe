// @vitest-environment jsdom
/** What becomes of a written send once its prompt has an outcome other than insertion. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { useHeldQueue } from '../../composer/queue/held-queue-store';
import { getUnsent, holdUnsent, unsentMetadata } from '../../composer/unsent/unsent-store';
import { sendChatMessage } from '../chat-actions';
import { CHAT, makeHost } from './chat-action-kit';
import { makeCompleteAttachment, makeMsg } from './acp-test-kit';

const WRITTEN_AT = '2026-11-24T10:00:05.000Z';
const withdrawn = (reason: string): PromptOutcome => ({ kind: 'withdrawn', reason, error: { code: -32800 } });
const held = () => useHeldQueue.getState().byChat[CHAT] ?? [];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
  useHeldQueue.setState({ byChat: {} });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(WRITTEN_AT));
});
afterEach(() => void vi.useRealTimers());

it.each<[string, PromptOutcome, boolean]>([
  ['a Stop withdrew comes back as a held row, where it stood', withdrawn('session_cancel'), true],
  ['the session closed under comes back the same way', withdrawn('closed'), true],
  ['the user removed goes for good', withdrawn('removed'), false],
])('a send %s', async (_name, outcome, back) => {
  const rig = makeHost({ running: true });
  await sendChatMessage(rig.host, makeMsg('later', [makeCompleteAttachment('a.png')]));
  vi.setSystemTime(new Date('2026-11-24T10:00:09.000Z'));

  await rig.settle(0, outcome);

  expect(rig.pending()).toBeUndefined();
  const row = { content: 'later', attachmentIds: ['att-1'], timestamp: WRITTEN_AT };
  expect(held()).toMatchObject(back ? [row] : []);
});

it.each<[string, PromptOutcome, string]>([
  ['withdrawn by a Stop', withdrawn('session_cancel'), 'none'],
  ['that may have arrived', { kind: 'uncertain', error: new Error('connection closed') }, 'unknown'],
])(
  'keeps a draft’s first message %s for its composer, with its files, and holds nothing',
  async (_name, outcome, delivery) => {
    const draft = { text: 'hi', items: [], attachments: [], references: {} };
    const id = holdUnsent({ threadId: CHAT, draft, sent: [] });
    const rig = makeHost();
    const message = { ...makeMsg('hi', [makeCompleteAttachment('a.png')]), metadata: unsentMetadata(id) };
    await sendChatMessage(rig.host, message as unknown as AppendMessage);

    await rig.settle(0, outcome);

    expect(rig.pending()).toMatchObject({ status: 'failed', stage: 'send', attachments: [{ name: 'a.png' }] });
    expect(getUnsent(id)?.failure?.delivery).toBe(delivery);
    expect(held()).toEqual([]);
  },
);
