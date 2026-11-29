import { expect, it, vi } from 'vitest';
import { normalizeMessage } from '../../view-model/aui-bridge';
import { transcriptMarkdown } from '../transcript-markdown';

it('includes full saved child Markdown in transcript order', async () => {
  const messages = [
    normalizeMessage({ role: 'user', content: 'Parent prompt' }),
    normalizeMessage({
      role: 'assistant',
      content: [
        { type: 'text', text: 'Before' },
        {
          type: 'tool-call',
          toolCallId: 'saved-child',
          toolName: 'Task',
          args: {},
          providerMetadata: { mainframe: { subagentFact: { status: 'completed' } } },
          messages: [normalizeMessage({ role: 'assistant', content: 'Partial child copy' })],
        },
        { type: 'text', text: 'After' },
      ],
    }),
  ];
  const exportChild = vi.fn().mockResolvedValue('Older step\n\nChild answer');
  await expect(transcriptMarkdown(messages, exportChild)).resolves.toBe(
    'Parent prompt\n\nBefore\n\nOlder step\n\nChild answer\n\nAfter',
  );
  expect(exportChild).toHaveBeenCalledExactlyOnceWith('saved-child');
  exportChild.mockRejectedValue(new Error('unavailable'));
  await expect(transcriptMarkdown(messages, exportChild)).resolves.toBe(
    'Parent prompt\n\nBefore\n\nSub-agent transcript unavailable\n\nAfter',
  );
});
