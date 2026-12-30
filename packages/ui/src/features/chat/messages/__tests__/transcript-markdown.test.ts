import { expect, it, onTestFinished, vi } from 'vitest';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { mfToast } from '@/lib/toast';
import { normalizeMessage } from '../../view-model/aui-bridge';
import { downloadMarkdown, transcriptMarkdown } from '../transcript-markdown';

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

it('has the app save an export, and says it is saved only when it is', async () => {
  const host = new FakeHostBridge();
  const save = vi.spyOn(host.fs, 'saveDownload').mockRejectedValueOnce(new Error('disk full')).mockResolvedValue();
  const said = vi.spyOn(mfToast, 'success').mockImplementation(() => {});
  setHostForTesting(host);
  onTestFinished(() => {
    resetHostForTesting();
    said.mockRestore();
  });

  await expect(downloadMarkdown('# Plan', 'chat')).rejects.toThrow('disk full');
  expect(said).not.toHaveBeenCalled();
  await downloadMarkdown('# Plan', 'chat');
  expect(save).toHaveBeenLastCalledWith(expect.stringMatching(/^chat-\d+\.md$/), '# Plan');
  expect(said).toHaveBeenCalledTimes(1);
});
