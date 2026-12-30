import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { copyText } from '../../../lib/copy';
import { composerDraftKey, useStoredDraft } from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';
import { Btn } from '../../ui/btn';
import { Drawer } from '../activity/ComposerTray';
import { QueueTray } from '../composer/QueueTray';
import { ReadOnlyFooter } from '../ReadOnlyFooter';
import { useTranscriptHost } from './TranscriptHost';

interface Props {
  chatId: string;
  note: string;
  children?: ReactNode;
}

/** A chat that stopped taking messages: what still waits in it, or was never sent, can be copied. */
export function ReadOnlyChat({ chatId, note, children }: Props) {
  const { request, state, failure } = useTranscriptHost();
  const serverId = useServersStore((s) => s.activeId);
  const { text } = useStoredDraft(composerDraftKey(serverId, chatId));
  const current = state.chatId === chatId && !failure;
  return (
    <>
      {current && state.queueRows.length + state.heldRows.length > 0 && (
        <Drawer>
          <QueueTray
            chatId={chatId}
            rows={state.queueRows}
            heldRows={state.heldRows}
            editingId={null}
            onCopy={(row) => void copyText(row.content)}
            onRemove={({ messageId }) => {
              const failed = () => Alert.alert('Could not remove queued message');
              void request(chatId, { type: 'remove-queued', chatId, messageId }).then(
                (done) => done || failed(),
                failed,
              );
            }}
          />
        </Drawer>
      )}
      <ReadOnlyFooter note={note}>
        {text.trim() !== '' && (
          <Btn small kind="tinted" testID="read-only-copy-draft" onPress={() => void copyText(text)}>
            Copy your unsent message
          </Btn>
        )}
        {children}
      </ReadOnlyFooter>
    </>
  );
}
