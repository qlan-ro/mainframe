import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AcpChatController } from '../controller/acp-chat-controller';
import { subagentFact } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { normalizeMessage } from '../view-model/aui-bridge';

export async function downloadMarkdown(content: string, name: string): Promise<void> {
  await getHost().fs.saveDownload(`${name}-${Date.now()}.md`, content);
  mfToast.success('Saved to your Downloads folder');
}

export async function transcriptMarkdown(
  messages: readonly TranscriptMessage[],
  exportChild: (id: string) => Promise<string>,
): Promise<string> {
  const sections: string[] = [];
  for (const message of messages) {
    for (const part of message.content) {
      if (part.type === 'text') sections.push(part.text);
      if (part.type !== 'tool-call') continue;
      if (subagentFact(part)) {
        try {
          sections.push((await exportChild(part.toolCallId)) || 'Sub-agent transcript unavailable');
        } catch {
          sections.push('Sub-agent transcript unavailable');
        }
      } else if (part.messages?.length) sections.push(await transcriptMarkdown(part.messages, exportChild));
    }
  }
  return sections.filter(Boolean).join('\n\n');
}

export async function loadConversation(controller: AcpChatController) {
  await controller.load();
  if (controller.getState().loadState.type !== 'ready') throw new Error('The session’s history is unavailable');
  // The live window, even while the reader is in a window around a jump target.
  let history = controller.liveHistory;
  while (history.hasMore) {
    if (!(await controller.loadEarlierLive())) throw new Error('Couldn’t load the earlier messages');
    const next = controller.liveHistory;
    if (next.hasMore && next.floorItemId === history.floorItemId) throw new Error('History did not advance');
    history = next;
  }
  return controller.getState();
}

export async function exportConversation(controller: AcpChatController): Promise<string> {
  const state = await loadConversation(controller);
  return transcriptMarkdown(state.messages.map(normalizeMessage), (id) => controller.subagentHistory.export(id));
}
