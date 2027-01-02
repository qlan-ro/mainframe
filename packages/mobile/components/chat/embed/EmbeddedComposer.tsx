import { ChatActivity } from '../activity/ChatActivity';
import { ChatBot } from '../chat-bot';
import { useContext, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { GateDock } from './GateDock';
import { Alert } from 'react-native';
import type { BotDirectory, Chat } from '@qlan-ro/mainframe-types';
import type { EmbedComposerCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { adapterCanSteer } from '@qlan-ro/mainframe-client-core/controller/can-steer';
import { useAdaptersStore } from '../../../store/adapters';
import {
  composerDraftKey,
  isDraftSending,
  isSentAgain,
  sendAs,
  useDraftSending,
  useStoredDraft,
} from '../../../store/composer-drafts';
import { endEdit, openEdit, startEdit, useOpenEdit } from '../../../store/open-edits';
import { isChanged } from '../../../store/send-copies';
import { followDraftPictures } from '../../../store/picture-uploads';
import { sendPictures } from './picture-send';
import { useProjectsStore } from '../../../store/projects';
import { useServersStore } from '../../../store/servers';
import { useTakenBack, type TakenBack } from '../../../store/taken-back';
import { QueueTray } from '../composer/QueueTray';
import { useCopiedDrafts } from '../composer/useCopiedDrafts';
import { HeldBatchChanged } from '../../../lib/transcript-bridge';
import { Composer } from '../Composer';
import { ComposerNotes } from '../composer/ComposerNotes';
import { useDraftNotice } from '../composer/useDraftNotice';
import { useTranscriptHost } from './TranscriptHost';
import { useLostWorker } from '../../../hooks/useLostWorker';
import { stillAsks, usePushedRequest } from '../../../store/pushed-request';
import { useChatVoice } from '../../voice/useChatVoice';

interface Props {
  activity?: ReactNode;
  chatId: string;
  chat?: Chat;
  bots?: BotDirectory;
  notice?: string;
  /** The person wrote to the chat, not to a queued message. */
  onWrote?: () => void;
}

function stopFailure() {
  Alert.alert('Could not confirm Stop', 'The chat didn’t respond. If the agent is still working, tap Stop again.');
}

function useComposerState({ chatId, chat }: Props) {
  const { request, state, failure, tellUploads } = useTranscriptHost();
  const supportsSteer = useAdaptersStore((s) => adapterCanSteer(s.adapters, chat?.adapterId));
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === chat?.projectId));
  const [serverId] = useState(() => useServersStore.getState().activeId);
  const draftKey = composerDraftKey(serverId, chatId);
  const editing = useOpenEdit(draftKey);
  // An ordinary send is out: an edit would cover its draft and uncover it once the send is done.
  const sendPending = useDraftSending(draftKey);
  useDraftNotice(draftKey);
  const { images } = useStoredDraft(draftKey);
  useEffect(() => followDraftPictures(draftKey, chatId, images), [draftKey, chatId, images]);
  const copies = useCopiedDrafts(chatId, sendPending || editing !== undefined);
  const current = state.chatId === chatId && !failure;
  const [focused, setFocused] = useState(false);
  const voice = useChatVoice(chat);

  async function issue(command: EmbedComposerCommand) {
    if (!(await request(chatId, command))) throw new Error('The transcript could not confirm the command.');
  }

  const stop = () => void issue({ type: 'stop' }).catch(stopFailure);
  return {
    chatId,
    chat,
    state,
    supportsSteer,
    project,
    editing,
    draftKey,
    sendPending,
    copies,
    current,
    focused,
    setFocused,
    voice,
    issue,
    tellUploads,
    stop,
  };
}

type ComposerState = ReturnType<typeof useComposerState>;

/** Goes on once the open edit may go: one with unsaved changes is given up only when the person says so. */
function leaveEdit(draftKey: string, go: () => void) {
  const edit = openEdit(draftKey);
  if (!edit || !isChanged(edit)) return go();
  Alert.alert('Discard your changes?', 'The message you are editing has changes that are not saved.', [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: go },
  ]);
}

function Queue({ model }: { model: ComposerState }) {
  const { chatId, state, editing, sendPending, draftKey, copies, issue } = model;
  return (
    <QueueTray
      chatId={chatId}
      rows={state.queueRows}
      heldRows={state.heldRows}
      editingId={editing?.messageId ?? null}
      editLocked={sendPending}
      onEdit={(row) => {
        if (isDraftSending(draftKey)) return;
        if (openEdit(draftKey)?.messageId !== row.messageId) leaveEdit(draftKey, () => startEdit(draftKey, row));
      }}
      onCopy={(row) =>
        leaveEdit(draftKey, () => {
          endEdit(draftKey);
          copies.copy(row.content, row.attachmentIds ?? []);
        })
      }
      onRemove={(row) => {
        void issue({ type: 'remove-queued', chatId, messageId: row.messageId }).then(
          () => {
            if (openEdit(draftKey)?.messageId === row.messageId) endEdit(draftKey);
          },
          () =>
            Alert.alert(
              'Could not remove queued message',
              'The chat didn’t confirm removal. Check the queue before trying again.',
            ),
        );
      }}
      onSendHeld={(rows) => {
        void issue({ type: 'send-held', chatId, rows }).catch((error) =>
          error instanceof HeldBatchChanged
            ? Alert.alert('Held messages changed', 'Nothing was sent. Review them, then tap Send again.')
            : Alert.alert(
                'Could not confirm delivery',
                'The chat didn’t respond. Check for the message before sending it again.',
              ),
        );
      }}
    />
  );
}

function MessageBox({ model, onWrote }: { model: ComposerState; onWrote?: () => void }) {
  const { voice, setFocused, current, state, chatId, draftKey, chat, project, supportsSteer, copies, stop } = model;
  const lost = useLostWorker() !== undefined;
  return (
    <Composer
      shared
      takesQuotes={current}
      voice={{ button: voice.button, panel: null }}
      onFocusChange={setFocused}
      contextPercent={current ? state.contextPercent : undefined}
      hasMessages={current && state.hasMessages}
      queuedCount={current ? state.queuedCount : 0}
      chatId={chatId}
      draftKey={draftKey}
      projectId={chat?.projectId}
      projectPath={chat?.worktreePath ?? chat?.boundProjectPath ?? project?.path}
      adapterId={chat?.adapterId}
      sendDisabled={!current || !state.canSend || lost}
      isWorking={current && (state.running || state.stopping)}
      isStopping={current && state.stopping}
      canSteer={current && (state.running || state.hasMessages) && !state.stopping && supportsSteer}
      copiedDraft={copies.draft}
      onCopiedDraftConsumed={copies.consumed}
      onStop={stop}
      onSend={sendMessage(model, onWrote)}
    />
  );
}

function sendMessage(
  { editing, issue, tellUploads, chatId, draftKey, voice, state }: ComposerState,
  onWrote?: () => void,
): React.ComponentProps<typeof Composer>['onSend'] {
  return async (text, images, steer) => {
    if (editing) {
      await issue({ type: 'edit-queued', chatId, messageId: editing.messageId, text });
      if (images.length) Alert.alert('Images kept in the composer', 'Queued edits can update the text only.');
      return;
    }
    onWrote?.();
    // What voice cannot take, it gives back to this chat's draft.
    if (!images.length && !(steer && state.running) && !isSentAgain(draftKey) && voice.send(text)) return;
    voice.expect(text);
    const { key } = sendAs(draftKey, text);
    const { done, ...pictures } = sendPictures(
      { chatId, draftKey, key, uris: images.map(({ uri }) => uri) },
      tellUploads,
    );
    try {
      await issue({
        type: 'send',
        key,
        text,
        steer,
        images: images.map(({ name, mediaType, base64 }) => ({ name, mediaType, base64 })),
        ...pictures,
      });
    } finally {
      done();
    }
  };
}

/** Take back in the transcript: out of the queue first, then into the message box with its images. */
function useTakeBack({ chatId, copies, issue }: ComposerState) {
  const message = useTakenBack((s) => (s.message?.chatId === chatId ? s.message : null));
  const take = useEffectEvent(async ({ messageId, content, attachmentIds }: TakenBack) => {
    try {
      await issue({ type: 'remove-queued', chatId, messageId });
      copies.copy(content, attachmentIds ?? []);
    } catch {
      Alert.alert('Could not take the message back', 'The agent may have read it already. Check the chat.');
    }
  });
  useEffect(() => {
    if (!message) return;
    useTakenBack.setState({ message: null });
    void take(message);
  }, [message]);
}

export function EmbeddedComposer(props: Props) {
  const { chatId, chat, bots, notice, onWrote, activity } = props;
  const model = useComposerState(props);
  useTakeBack(model);
  const { current, voice, focused, state, editing, stop, draftKey } = model;
  // A bot's request stands in the chat itself, over a message box that stays.
  const inChat = useContext(ChatBot) !== null;
  const asked = usePushedRequest((s) => s.request?.chatId === chatId && stillAsks(s.request));
  return (
    <>
      {voice.panel}
      <GateDock
        focused={focused}
        pending={!inChat && ((current && state.gatePending) || asked) && !editing}
        stop={current ? stop : undefined}
        notes={<ComposerNotes {...{ chatId, draftKey, bots, notice }} projectId={chat?.projectId} />}
        drawer={
          <ChatActivity chatId={chatId} writable={current}>
            {activity}
            {current && <Queue model={model} />}
          </ChatActivity>
        }
      >
        <MessageBox model={model} onWrote={onWrote} />
      </GateDock>
    </>
  );
}
