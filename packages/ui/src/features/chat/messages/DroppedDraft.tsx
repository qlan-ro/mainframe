import { useAui, useAuiState } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { findByChatId } from '../orchestration/use-session-items';
import { readLiveComposerState } from '../composer/read-live-composer-state';

export function droppedContent(body: string): { reason: string; unsent?: string } {
  if (body.startsWith('{')) {
    try {
      const data: unknown = JSON.parse(body);
      if (
        data &&
        typeof data === 'object' &&
        'reason' in data &&
        typeof data.reason === 'string' &&
        'unsent' in data &&
        typeof data.unsent === 'string'
      ) {
        return { reason: data.reason, unsent: data.unsent };
      }
    } catch {
      return { reason: body };
    }
  }
  return { reason: body };
}

export function DroppedDraft({ chatId, text }: { chatId: string; text: string }) {
  const aui = useAui();
  const id = useAuiState((s) => {
    const item = findByChatId(s.threads.threadItems, chatId);
    return item?.status === 'regular' ? item.id : undefined;
  });
  async function prepare() {
    if (!id) return;
    try {
      await aui.threads.switchToThread(id);
      if (aui.threads.getState().mainThreadId !== id) return;
      const composer = aui.threads.thread('main').composer();
      composer.setText([readLiveComposerState(composer).text, text].filter(Boolean).join('\n\n'));
    } catch {
      mfToast.error('Could not open the draft. Copy the message from this notice.');
    }
  }
  return (
    <>
      <div className="whitespace-pre-wrap select-text">{text}</div>
      {id && (
        <Button data-testid={'chat-recover-' + chatId} variant="outline" size="sm" onClick={() => void prepare()}>
          Send it yourself
        </Button>
      )}
    </>
  );
}
