import {
  EMBED_VERSION,
  embedCommand,
  embedFindCommand,
  embedRequestId,
  type EmbedEvent,
  type EmbedComposerCommand,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import { ApiRequestError } from '@/lib/api/http';
import { useUiPrefs } from '@/store/ui-prefs';
import { settled, useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { inTranscript, shownHeld } from '@/features/chat/composer/queue/held-batch';
import { withSteer } from '@/features/chat/controller/steer';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import type { z } from 'zod';
import type {
  embedBotChat,
  embedBotDisplay,
  embedConfig,
  embedPreferences,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { RulesAnswer } from './host-rules';
import { sessionCommandsFeed, sessionConfigFeed } from './session-list-feeds';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (json: string) => void };
    mainframeTranscriptReceive?: (command: unknown) => Promise<void>;
  }
}

type EventPayload<T = EmbedEvent> = T extends EmbedEvent ? Omit<T, 'version'> : never;
export function post(event: EventPayload): void {
  window.ReactNativeWebView?.postMessage(JSON.stringify({ ...event, version: EMBED_VERSION }));
}

type Result = Pick<Extract<EmbedEvent, { type: 'result' }>, 'ok' | 'code' | 'failedId'>;

type Controller = Pick<
  AcpChatController,
  'getState' | 'subscribeState' | 'cancel' | 'sendMessage' | 'editQueued' | 'cancelQueued' | 'sendHeld'
>;
type ChatState = ReturnType<Controller['getState']>;

const queuedIds = (state: ChatState) => new Set(Object.values(state.interactions.queued).map((row) => row.messageId));

/** What this window holds for the chat and can send again: not on its way, nor queued or sent after all. */
function heldRows(state: ChatState) {
  const shown = inTranscript(state);
  const now = Date.now();
  return (useHeldQueue.getState().byChat[state.chatId] ?? [])
    .map((row) => settled(row, now))
    .filter((row) => !row.claim && !shown.has(row.messageId))
    .map(shownHeld);
}

/** A held row is this window's own: its edits and removal stay here. A queued one is the daemon's. */
const isHeld = (state: ChatState, messageId: string) =>
  !queuedIds(state).has(messageId) &&
  (useHeldQueue.getState().byChat[state.chatId] ?? []).some((row) => row.messageId === messageId);

function canSend({ chatConfig, loadState }: ReturnType<Controller['getState']>): boolean {
  return (
    loadState.type === 'ready' &&
    chatConfig != null &&
    !chatConfig.delegation &&
    !chatConfig.directoryMissing &&
    chatConfig.status !== 'archived'
  );
}

function observe(controller: Controller): () => void {
  let lastState = '';
  const publish = () => {
    const state = controller.getState();
    const event = {
      type: 'chat-state' as const,
      chatId: state.chatId,
      load: state.loadState.type,
      runState: state.runState.type,
      contextPercent: state.contextUsage?.percentage,
      hasMessages: state.messages.length > 0,
      queuedCount: Object.keys(state.interactions.queued).length,
      queueRows: Object.values(state.interactions.queued)
        .filter((row) => !row.steered)
        .map(({ messageId, content, attachmentIds, pauseReason, heldByWork, delivery }) => ({
          messageId,
          content,
          attachmentIds,
          delivery,
          pauseReason: delivery ? undefined : pauseReason,
          heldByWork,
        })),
      heldRows: heldRows(state),
      pendingSends: Object.keys(state.pendingUserMessages),
      gatePending: Object.keys(state.interactions.permissions).length > 0,
      canSend: canSend(state),
    };
    commands.sync();
    config.sync();
    const snapshot = JSON.stringify(event);
    if (lastState === snapshot) return;
    lastState = snapshot;
    post(event);
  };
  const commands = sessionCommandsFeed(controller, post);
  const config = sessionConfigFeed(controller, post);
  const unsubscribe = controller.subscribeState(publish);
  const unsubscribeHeld = useHeldQueue.subscribe(publish);
  publish();
  return () => {
    unsubscribe();
    unsubscribeHeld();
    commands.stop();
    config.stop();
  };
}

async function act(controller: Controller, command: EmbedComposerCommand) {
  const state = controller.getState();
  if (command.chatId && state.chatId !== command.chatId) return false;
  if (command.type === 'stop') {
    if (state.runState.type !== 'running') return false;
    await controller.cancel();
    return true;
  }
  if (!canSend(state)) return false;
  if (command.type === 'send-held') {
    // Sends exactly the rows the phone showed when the user pressed Send, or none if they changed.
    const outcome = await controller.sendHeld(command.rows[0]!.messageId, command.rows);
    return outcome === 'changed' ? ('held_changed' as const) : true;
  }
  if (command.type !== 'send' && isHeld(state, command.messageId)) return actOnHeld(state.chatId, command);
  if (command.type === 'remove-queued') return controller.cancelQueued(command.messageId);
  if (command.type === 'edit-queued') {
    await controller.editQueued(command.messageId, command.text);
    return true;
  }
  return submit(controller, command);
}

function actOnHeld(chatId: string, command: Extract<EmbedComposerCommand, { type: 'edit-queued' | 'remove-queued' }>) {
  const held = useHeldQueue.getState();
  if (command.type === 'edit-queued') return held.edit(chatId, command.messageId, command.text);
  held.remove(chatId, command.messageId);
  return true;
}

async function submit(controller: Controller, command: Extract<EmbedComposerCommand, { type: 'send' }>) {
  const previous = controller.getState().pendingUserMessages;
  try {
    await controller.sendMessage(
      {
        role: 'user',
        content: [{ type: 'text', text: command.text }],
        attachments: (command.images ?? []).map(({ name, mediaType, base64 }, index) => ({
          id: String(index),
          type: 'image',
          name,
          contentType: mediaType,
          status: { type: 'complete' },
          content: [{ type: 'image', image: `data:${mediaType};base64,${base64}` }],
        })),
        createdAt: new Date(),
        metadata: { custom: {} },
        parentId: null,
        sourceId: null,
        runConfig: command.steer ? withSteer(undefined) : undefined,
      },
      true,
    );
    return true;
  } catch (error) {
    const failed = Object.values(controller.getState().pendingUserMessages).find(
      (pending) => pending.status === 'failed' && pending.error === error && pending !== previous[pending.clientId],
    );
    if (!failed) throw error;
    return { failedId: failed.clientId };
  }
}

/** Find follows typing, so it is fire-and-forget: no result, and it never waits behind a send. */
function routeFind(input: unknown, controller: Controller | undefined, find?: FindHandler) {
  const command = embedFindCommand.safeParse(input);
  if (command.success && controller?.getState().chatId === command.data.chatId) find?.(command.data);
  return command.success;
}

type FindHandler = (command: z.output<typeof embedFindCommand>) => void;

type Session = {
  controller: () => Controller | undefined;
  start: (config: z.output<typeof embedConfig>) => void;
  open: (chatId: string) => void;
  rules?: (answer: RulesAnswer) => void;
  showBot?: (chat: z.output<typeof embedBotChat>, display: z.output<typeof embedBotDisplay>) => void;
};

export function installBridge({
  init,
  initialConfig,
  openChat,
  find,
  rules,
  showBot,
}: {
  initialConfig?: z.output<typeof embedConfig>;
  init: (config: z.output<typeof embedConfig>) => Controller;
  openChat: (chatId: string) => Controller;
  find?: FindHandler;
  rules?: Session['rules'];
  showBot?: Session['showBot'];
}) {
  let controller: Controller | undefined;
  let unsubscribe: (() => void) | undefined;
  const attach = (next: Controller) => {
    unsubscribe?.();
    controller = next;
    unsubscribe = observe(next);
  };
  const session: Session = {
    controller: () => controller,
    start: (config) => {
      applyPreferences(config);
      attach(init(config));
    },
    open: (chatId) => attach(openChat(chatId)),
    rules,
    showBot,
  };
  let lastSend: { id: string; result: Promise<Result> } | undefined;
  window.mainframeTranscriptReceive = async (input) => {
    if (routeFind(input, controller, find)) return;
    const id = embedRequestId.safeParse(
      input && typeof input === 'object' && 'requestId' in input ? input.requestId : undefined,
    );
    if (!id.success) return;
    const parsed = embedCommand.safeParse(input);
    const command = parsed.success ? parsed.data : undefined;
    if (command?.type === 'send') {
      if (lastSend?.id !== id.data) lastSend = { id: id.data, result: execute(session, command) };
      post({ type: 'result', requestId: id.data, ...(await lastSend.result) });
      return;
    }
    post({ type: 'result', requestId: id.data, ...(await execute(session, command)) });
  };
  if (initialConfig) session.start(initialConfig);
}

/**
 * The host's choice replaces the page's stored one, and still applies when the page cannot store it.
 * The phone has no Workspace, so its links open in the browser.
 */
function applyPreferences({ showRunningSteps, showMentionedFiles }: z.output<typeof embedPreferences>) {
  try {
    useUiPrefs.setState({ showRunningSteps, showMentionedFiles, openLinksIn: 'browser' });
  } catch {
    // zustand persist updates memory before it writes, so only the saved copy failed.
  }
}

async function execute(session: Session, command: z.output<typeof embedCommand> | undefined): Promise<Result> {
  const controller = session.controller();
  let ok = false;
  try {
    if (command) {
      if (command.type === 'preferences') {
        applyPreferences(command);
        ok = true;
      } else if (command.type === 'project-rules') {
        session.rules?.(command);
        ok = true;
      } else if (command.type === 'show-bot-chat') {
        if (controller || !session.showBot) return { ok: false };
        applyPreferences({ ...command.display, showMentionedFiles: false });
        session.showBot(command.chat, command.display);
        ok = true;
      } else if (command.type === 'init' && !controller) {
        session.start(command.config);
        ok = true;
      } else if (command.type === 'open-chat' && controller) {
        session.open(command.chatId);
        ok = true;
      } else if (controller && command.type !== 'init' && command.type !== 'open-chat') {
        const outcome = await act(controller, command);
        if (outcome === 'held_changed') return { ok: false, code: outcome };
        if (typeof outcome === 'object') return { ok: false, code: 'send_failed', ...outcome };
        ok = outcome;
      }
    }
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 409 && error.code === 'queued_message_gone') {
      return { ok: false, code: 'queued_message_gone' };
    }
  }
  return { ok };
}
