import {
  EMBED_VERSION,
  embedCommand,
  embedBarCommand,
  embedRequestId,
  type EmbedEvent,
  type EmbedComposerCommand,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import { queuePause } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import type { EmbedEarlierSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import { ApiRequestError } from '@/lib/api/http';
import { useUiPrefs } from '@/store/ui-prefs';
import { change, drop, REMOVABLE, useOutbox } from '@/features/chat/outbox/outbox';
import { heldRecords, shownHeld } from '@/features/chat/outbox/held-rows';
import { withSendKey, withSteer } from '@/features/chat/controller/steer';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import type { z } from 'zod';
import type {
  embedBotChat,
  embedBotDisplay,
  embedConfig,
  embedFindCommand,
  embedPageCommand,
  embedPreferences,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { RulesAnswer } from './host-rules';
import { answeredSends, type Result } from './send-answers';
import { SendFollower, type FollowedController } from './unsettled-sends';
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

type Controller = FollowedController &
  Pick<AcpChatController, 'cancel' | 'sendMessage' | 'editQueued' | 'cancelQueued' | 'sendHeld'>;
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
        .map((row) => ({
          messageId: row.messageId,
          content: row.content,
          attachmentIds: row.attachmentIds,
          delivery: row.delivery,
          pauseReason: row.delivery ? undefined : queuePause(row, state.chatConfig?.stoppedBy),
          heldByWork: row.heldByWork,
        })),
      heldRows: heldRecords(state).map(shownHeld),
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
  const unsubscribeHeld = useOutbox.subscribe(publish);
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
  if (command.type !== 'send' && heldRecords(state).some(({ id }) => id === command.messageId))
    return actOnHeld(command);
  if (command.type === 'remove-queued') return controller.cancelQueued(command.messageId);
  if (command.type === 'edit-queued') {
    await controller.editQueued(command.messageId, command.text);
    return true;
  }
  return submit(controller, command);
}

function actOnHeld(command: Extract<EmbedComposerCommand, { type: 'edit-queued' | 'remove-queued' }>) {
  const { type, messageId } = command;
  if (type === 'remove-queued') {
    return drop(messageId, REMOVABLE);
  }
  const { text } = command;
  const edited = change(messageId, ['failed', 'uncertain', 'returned'], ({ message }) => ({
    ...(text !== message?.text && {
      key: crypto.randomUUID(),
      draft: undefined,
      maybe: undefined,
      messageId: undefined,
      state: 'failed' as const,
    }),
    message: { ...message, text },
  }));
  return edited !== undefined;
}

async function submit(controller: Controller, command: Extract<EmbedComposerCommand, { type: 'send' }>) {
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
        runConfig: withSendKey(command.steer ? withSteer(undefined) : undefined, command.key),
      },
      { inTranscript: true },
    );
    return true;
  } catch (error) {
    if (controller.getState().pendingUserMessages[command.key]?.status !== 'failed') throw error;
    return 'send_failed' as const;
  }
}

/** The app's Find and page bars answer at once: no result, and they never wait behind a send. */
function routeBar(input: unknown, controller: Controller | undefined, { find, page }: BarHandlers) {
  const command = embedBarCommand.safeParse(input).data;
  if (command && controller?.getState().chatId === command.chatId) {
    if (command.type === 'find') find?.(command);
    else page?.(command);
  }
  return command !== undefined;
}

interface BarHandlers {
  find?: (command: z.output<typeof embedFindCommand>) => void;
  page?: (command: z.output<typeof embedPageCommand>) => void;
}

type Session = {
  controller: () => Controller | undefined;
  start: (config: z.output<typeof embedConfig>, earlier?: EmbedEarlierSend[]) => void;
  open: (chatId: string, earlier?: EmbedEarlierSend[]) => void;
  removed: (messageId: string) => void;
  rules?: (answer: RulesAnswer) => void;
  showBot?: (chat: z.output<typeof embedBotChat>, display: z.output<typeof embedBotDisplay>) => void;
};

interface BridgeOptions extends BarHandlers {
  initialConfig?: z.output<typeof embedConfig>;
  init: (config: z.output<typeof embedConfig>) => Controller;
  openChat: (chatId: string) => Controller;
  rules?: Session['rules'];
  showBot?: Session['showBot'];
}

export function installBridge({ init, initialConfig, openChat, find, page, rules, showBot }: BridgeOptions) {
  let controller: Controller | undefined;
  let unsubscribe: (() => void) | undefined;
  let sends: SendFollower | undefined;
  const followers = new WeakMap<Controller, SendFollower>();
  const attach = (next: Controller, earlier?: EmbedEarlierSend[]) => {
    unsubscribe?.();
    sends?.hide();
    controller = next;
    unsubscribe = observe(next);
    sends = followers.get(next) ?? followSends(next);
    followers.set(next, sends);
    sends.show(earlier);
  };
  const session: Session = {
    controller: () => controller,
    removed: (messageId) => sends?.removed(messageId),
    start: (config, earlier) => {
      applyPreferences(config);
      attach(init(config), earlier);
    },
    open: (chatId, earlier) => attach(openChat(chatId), earlier),
    rules,
    showBot,
  };
  const sendOnce = answeredSends((command) => ({ result: execute(session, command), sends }), post);
  window.mainframeTranscriptReceive = async (input) => {
    if (routeBar(input, controller, { find, page })) return;
    const id = embedRequestId.safeParse(
      input && typeof input === 'object' && 'requestId' in input ? input.requestId : undefined,
    );
    if (!id.success) return;
    const parsed = embedCommand.safeParse(input);
    const command = parsed.success ? parsed.data : undefined;
    if (command?.type === 'send') {
      await sendOnce(id.data, command);
      return;
    }
    post({ type: 'result', requestId: id.data, ...(await execute(session, command)) });
  };
  if (initialConfig) session.start(initialConfig);
}

const followSends = (controller: Controller) =>
  new SendFollower(controller, (sends) => post({ type: 'sends', chatId: controller.getState().chatId, sends }));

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

type Command = z.output<typeof embedCommand> | Extract<EmbedComposerCommand, { type: 'send' }>;

async function execute(session: Session, command: Command | undefined): Promise<Result> {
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
        session.start(command.config, command.sends);
        ok = true;
      } else if (command.type === 'open-chat' && controller) {
        session.open(command.chatId, command.sends);
        ok = true;
      } else if (controller && command.type !== 'init' && command.type !== 'open-chat') {
        const outcome = await act(controller, command);
        if (typeof outcome === 'string') return { ok: false, code: outcome };
        if (outcome && command.type === 'remove-queued') session.removed(command.messageId);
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
