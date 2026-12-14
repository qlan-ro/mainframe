import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { EmbedComposerCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { adapterCanSteer } from '@qlan-ro/mainframe-client-core/controller/can-steer';
import { useAdaptersStore } from '../../../store/adapters';
import { useProjectsStore } from '../../../store/projects';
import { Text } from '../../ui/text';
import { QueueResume } from '../composer/QueueResume';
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
  const current = state.chatId === chatId && !failure;
  // What a Stop gave back comes first: the queue behind it is still the agent's.
  const rows = [...state.heldRows.map((row) => ({ ...row, held: true })), ...state.queueRows];

  async function issue(command: EmbedComposerCommand) {
    if (!(await request(chatId, command))) throw new Error('The transcript could not confirm the command.');
  }

  return (
    <>
      {current && rows.length > 0 && (
        <ScrollView style={{ maxHeight: 132, flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {rows.map((row, index) => (
            <View key={row.messageId} className="mx-2 flex-row items-center rounded-lg bg-mv-content-2 px-2">
              {'held' in row && (
                <Text className="mr-2 text-xs text-mv-text-3">
                  {row.unconfirmed ? 'May have been sent' : 'Not sent'}
                </Text>
              )}
              <Text numberOfLines={1} className="flex-1 text-mv-text">
                {row.content || 'Image attachment'}
              </Text>
              {'held' in row && index === 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    row.unconfirmed ? 'Send the held messages again' : 'Send the messages that were not sent'
                  }
                  className="min-h-11 min-w-11 items-center justify-center px-2"
                  onPress={() => {
                    void issue({ type: 'send-held', chatId, messageId: row.messageId }).catch(() =>
                      Alert.alert('Could not send the message'),
                    );
                  }}
                >
                  <Text className="text-mv-text">Send</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Edit queued message ${index + 1}`}
                className="min-h-11 min-w-11 items-center justify-center px-2"
                onPress={() => {
                  setCopiedDraft(null);
                  setEditing(row);
                  setPrefill(row.content);
                }}
              >
                <Text className="text-mv-text">Edit</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Copy queued message ${index + 1} to composer`}
                className="min-h-11 min-w-11 items-center justify-center px-2"
                onPress={() => {
                  void copyQueuedDraft(chatId, row.content, row.attachmentIds ?? []).then((draft) => {
                    setEditing(null);
                    setPrefill(null);
                    setCopiedDraft(draft);
                    if (draft.failed.length) Alert.alert('Some attachments could not be copied');
                  });
                }}
              >
                <Text className="text-mv-text">Copy</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove queued message ${index + 1}`}
                className="min-h-11 min-w-11 items-center justify-center px-2"
                onPress={() => {
                  void issue({ type: 'remove-queued', chatId, messageId: row.messageId }).catch(() =>
                    Alert.alert('Could not remove queued message'),
                  );
                }}
              >
                <Text className="text-mv-text">Remove</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}
      {current && <QueueResume chatId={chatId} rows={state.queueRows} />}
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
        copiedDraft={copiedDraft}
        onCopiedDraftConsumed={() => setCopiedDraft(null)}
        prefillText={prefill}
        onPrefillConsumed={() => setPrefill(null)}
        onCancelEdit={() => setEditing(null)}
        onStop={() => void issue({ type: 'stop' }).catch(() => Alert.alert('Could not stop the turn'))}
        onSend={async (text, images, metadata, steer) => {
          if (editing) {
            await issue({ type: 'edit-queued', chatId, messageId: editing.messageId, text });
            setEditing(null);
            if (images.length) Alert.alert('Images kept in the composer', 'Queued edits can update the text only.');
            return;
          }
          await issue({
            type: 'send',
            text,
            steer,
            command: metadata?.command,
            images: images.map(({ name, mediaType, base64 }) => ({ name, mediaType, base64 })),
          });
        }}
      />
    </>
  );
}
