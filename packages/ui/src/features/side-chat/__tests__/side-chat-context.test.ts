import { expect, it, vi } from 'vitest';
import { stamp, stamped } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useComposerSegments } from '../../chat/composer/segments/segment-store';
import { prepareSideChat } from '../side-chat-context';
import { registerSideChat } from '../side-chat-ids';

const parent = vi.hoisted(() => ({ getState: vi.fn(), liveHistory: { hasMore: false }, load: vi.fn() }));
vi.mock('../../sessions/runtime/chat-controller-registry', () => ({ chatControllerRegistry: { get: () => parent } }));
it('attaches only finished replies and lets the user remove the conversation without losing the selection', async () => {
  parent.getState.mockReturnValue({
    ...createChatThreadState('p'),
    loadState: { type: 'ready' },
    runState: { type: 'running' },
    messages: [
      { role: 'user', id: 'u', content: 'Question' },
      {
        role: 'assistant',
        id: 'a',
        content: 'Answer',
        metadata: { custom: { mainframe: stamped([stamp('1', 'answer')]) } },
      },
      { role: 'user', id: 'u2', content: 'Next' },
      {
        role: 'assistant',
        id: 'a2',
        content: 'Writing',
        metadata: { custom: { mainframe: stamped([stamp('2', 'answer')]) } },
        status: { type: 'running' },
      },
    ],
  });
  const attach = await prepareSideChat('p', 'Selected');
  registerSideChat('s', 'p');
  attach('s');
  const draft = () => useComposerSegments.getState().byThread.s!;
  expect(draft().committed.map((s) => s.quote)).toEqual(['You: Question\n\nAssistant: Answer']);
  useComposerSegments.getState().dismiss('s', draft().committed[0]!.id);
  expect(draft().committed).toEqual([]);
  expect(draft().liveQuote?.text).toBe('Selected');
  (await prepareSideChat('p'))('s');
  expect(draft().committed).toEqual([]);
});
