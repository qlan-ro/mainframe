import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { EmbedComposerCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { adapterCanSteer } from '@qlan-ro/mainframe-client-core/controller/can-steer';
import { useAdaptersStore } from '../../../store/adapters';
import { useProjectsStore } from '../../../store/projects';
import { QueueTray } from '../composer/QueueTray';
import { copyQueuedDraft, type QueuedDraft } from '../composer/queued-draft';
import { Composer } from '../Composer';
import { useTranscriptHost } from './TranscriptHost';

export function EmbeddedComposer({ chatId, chat }: { chatId: string; chat?: Chat }) {
  const { request, state, failure } = useTranscriptHost();
  const supportsSteer = useAdaptersStore((s) => adapterCanSteer(s.adapters, chat?.adapterId));
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === chat?.projectId));
  const [editing, setEditing] = useState<{ messageId: string; content: string } | null>(null);
  const [prefill, setPrefill] = useState<string | null>(null);
  const [copiedDraft, setCopiedDraft] = useState<QueuedDraft | null>(null);
  // An ordinary send is out: an edit would set its draft aside and bring it back once the send is done.
  const [sendPending, setSendPending] = useState(false);
  const sendPendingRef = useRef(false);
  const current = state.chatId === chatId && !failure;

  async function issue(command: EmbedComposerCommand) {
    if (!(await request(chatId, command))) throw new Error('The transcript could not confirm the command.');
  }

  return (
    <>
      {current && (
        <QueueTray
          chatId={chatId}
          rows={state.queueRows}
          heldRows={state.heldRows}
          editingId={editing?.messageId ?? null}
          editLocked={sendPending}
          onEdit={(row) => {
            if (sendPendingRef.current) return;
            setCopiedDraft(null);
            setEditing(row);
            setPrefill(row.content);
          }}
          onCopy={(row) => {
            void copyQueuedDraft(chatId, row.content, row.attachmentIds ?? []).then((draft) => {
              setEditing(null);
              setPrefill(null);
              setCopiedDraft(draft);
              if (draft.failed.length) Alert.alert('Some attachments could not be copied');
            });
          }}
          onRemove={(row) => {
            void issue({ type: 'remove-queued', chatId, messageId: row.messageId }).then(
              () => setEditing((current) => (current?.messageId === row.messageId ? null : current)),
              () => Alert.alert('Could not remove queued message'),
            );
          }}
          onSendHeld={(row) => {
            void issue({ type: 'send-held', chatId, messageId: row.messageId }).catch(() =>
              Alert.alert('Could not send the message'),
            );
          }}
        />
      )}
      <Composer
        shared
        contextPercent={current ? state.contextPercent : undefined}
        hasMessages={current && state.hasMessages}
        queuedCount={current ? state.queuedCount : 0}
        chatId={chatId}
        projectId={chat?.projectId}
        projectPath={project?.path}
        adapterId={chat?.adapterId}
        sendDisabled={!current || !state.canSend}
        isWorking={current && (state.running || state.stopping)}
        isStopping={current && state.stopping}
        canSteer={current && state.running && !state.stopping && supportsSteer}
        isEditing={editing !== null}
        copiedDraft={sendPending ? null : copiedDraft}
        onCopiedDraftConsumed={() => setCopiedDraft(null)}
        prefillText={prefill}
        onPrefillConsumed={() => setPrefill(null)}
        onEndEdit={() => setEditing(null)}
        onSendPendingChange={(pending) => {
          sendPendingRef.current = pending;
          setSendPending(pending);
        }}
        onStop={() => void issue({ type: 'stop' }).catch(() => Alert.alert('Could not stop the turn'))}
        onSend={async (text, images, steer) => {
          if (editing) {
            await issue({ type: 'edit-queued', chatId, messageId: editing.messageId, text });
            if (images.length) Alert.alert('Images kept in the composer', 'Queued edits can update the text only.');
            return;
          }
          await issue({
            type: 'send',
            text,
            steer,
            images: images.map(({ name, mediaType, base64 }) => ({ name, mediaType, base64 })),
          });
        }}
      />
    </>
  );
}
