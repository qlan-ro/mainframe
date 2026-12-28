import { watchOwner } from '../outbox/scope';
import { useAui, useAuiState } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { mfToast } from '@/lib/toast';
import { findByChatId } from '../orchestration/use-session-items';
import { readLiveComposerState } from '../composer/read-live-composer-state';
import { takeTurn } from '@/features/sessions/navigation-turn';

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

export function DroppedDraft({ chatId, text, reason }: { chatId: string; text: string; reason: string }) {
  const aui = useAui();
  const id = useAuiState((s) => {
    const item = findByChatId(s.threads.threadItems, chatId);
    return item?.status === 'regular' ? item.id : undefined;
  });
  async function prepare() {
    if (!id) return;
    const owner = watchOwner();
    takeTurn();
    try {
      await aui.threads.switchToThread(id);
      if (!owner() || aui.threads.getState().mainThreadId !== id) return;
      const composer = aui.threads.thread('main').composer();
      composer.setText([readLiveComposerState(composer).text, text].filter(Boolean).join('\n\n'));
    } catch {
      mfToast.error('Couldn’t open the draft', { description: 'Copy the message from this notice.' });
    }
  }
  async function copy() {
    if (await writeToClipboard(text)) mfToast.success('Copied');
    else mfToast.error('Couldn’t copy the text');
  }
  return (
    <>
      <div className="whitespace-pre-wrap text-foreground select-text">{text}</div>
      <div className="mt-2.5 flex items-center gap-3 border-t pt-2.5">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{reason}</span>
        {id ? (
          <Button data-testid={'chat-recover-' + chatId} variant="outline" size="xs" onClick={() => void prepare()}>
            Send it yourself
          </Button>
        ) : (
          <Button data-testid={'chat-dropped-copy-' + chatId} variant="outline" size="xs" onClick={() => void copy()}>
            Copy text
          </Button>
        )}
      </div>
    </>
  );
}
