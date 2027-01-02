import { useCallback, useEffect, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import type { WebView } from 'react-native-webview';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type {
  EmbedComposerCommand,
  embedBotChat,
  embedBotDisplay,
  embedPreferences,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { EmbedEarlierSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import type { ProjectContext } from '@qlan-ro/mainframe-types';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { commandDiagnostic, HeldBatchChanged, type CommandOutcome } from '../../../lib/transcript-bridge';

export type BridgeCommand =
  | EmbedComposerCommand
  | { type: 'init'; config: object; sends?: EmbedEarlierSend[] }
  | { type: 'open-chat'; chatId: string; sends?: EmbedEarlierSend[] }
  | {
      type: 'show-bot-chat';
      chat: ReturnType<typeof embedBotChat.parse>;
      display: ReturnType<typeof embedBotDisplay.parse>;
    }
  | { type: 'project-rules'; id: string; rules?: ProjectContext; error?: string }
  | ({ type: 'preferences' } & ReturnType<typeof embedPreferences.parse>);

type Pending = Map<string, { command: BridgeCommand; settle: (outcome: CommandOutcome) => void }>;

const ACK_TIMEOUT = 35000;
const OVERTAKING = new Set<BridgeCommand['type']>(['stop', 'preferences', 'project-rules']);

/** A switch to another chat waits for `leavable`: the page finishes a send behind another chat, nothing else. */
type Lane = { settled: Promise<CommandOutcome>; leavable: Promise<unknown> };

/**
 * Commands to the transcript page, one acknowledgement each. Every command but those in `OVERTAKING` waits
 * for the one before it in its chat, so a chat's sends go out one at a time and in order. Stop and
 * preferences overtake them: a send held by its upload would otherwise keep them back until the prompt was
 * written. The project's rules overtake them too: the send ahead is what waits for the rules. A held Send
 * still waiting when a Stop overtakes it is dropped: the Stop may change the held rows it was bound to, so
 * the user reviews them first.
 *
 * Each command carries `secret`, which the page's own events then prove themselves with.
 */
export function useBridgeRequests(document: string, generation: string) {
  const web = useRef<WebView<unknown>>(null);
  const [secret] = useState(randomUUID);
  const sequence = useRef(0);
  const page = useRef(0);
  const pending = useRef<Pending>(new Map());
  const lanes = useRef(new Map<string, Lane>());
  const stops = useRef(0);

  useEffect(
    () => () => {
      page.current += 1;
      lanes.current.clear();
      const reset = [...pending.current.values()];
      pending.current.clear();
      for (const { settle } of reset) settle('page-reset');
    },
    [generation],
  );

  /** Settles the command `id` was written for and returns it, or nothing when it is settled already. */
  const acknowledge = useCallback((id: string, outcome: CommandOutcome) => {
    const answered = pending.current.get(id);
    answered?.settle(outcome);
    return answered?.command;
  }, []);

  const request = useCallback(
    async (command: BridgeCommand, active: () => boolean = () => true): Promise<CommandOutcome> => {
      const started = Date.now();
      const owner = page.current;
      const current = () => owner === page.current;
      const open = () => current() && active();
      const stopsBefore = command.type === 'stop' ? ++stops.current : stops.current;
      const overtaken = () => command.type === 'send-held' && stops.current !== stopsBefore;
      const transmit = (): Promise<CommandOutcome> =>
        overtaken()
          ? Promise.resolve('held_changed')
          : deliver({ web, document, secret, command, open, current, id: String(++sequence.current), pending });
      const outcome = await schedule(lanes.current, command, transmit);
      if (outcome === 'queued_message_gone') throw new ApiRequestError('Conflict', [], 409, outcome);
      if (outcome === 'held_changed') throw new HeldBatchChanged();
      if (outcome === 'page-reset' && command.type === 'send') throw new UnconfirmedSend();
      return commandDiagnostic(command.type, outcome, started);
    },
    [document, secret],
  );

  return { web, secret, request, acknowledge };
}

/** Starts `transmit` once every command that `command` waits for is settled; at once when there is none. */
function schedule(lanes: Map<string, Lane>, command: BridgeCommand, transmit: () => Promise<CommandOutcome>) {
  if (OVERTAKING.has(command.type)) return transmit();
  if (command.type === 'open-chat') {
    return Promise.all(Array.from(lanes.values(), ({ leavable }) => leavable)).then(transmit);
  }
  const chat = ('chatId' in command && command.chatId) || '';
  const ahead = lanes.get(chat)?.settled;
  const settled = ahead ? ahead.then(transmit) : transmit();
  const lane: Lane = { settled, leavable: command.type === 'send' ? Promise.resolve(ahead) : settled };
  lanes.set(chat, lane);
  void settled.then(() => {
    if (lanes.get(chat) === lane) lanes.delete(chat);
  });
  return settled;
}

type Delivery = {
  web: { current: WebView<unknown> | null };
  document: string;
  secret: string;
  command: BridgeCommand;
  open: () => boolean;
  current: () => boolean;
  id: string;
  pending: { current: Pending };
};

/** Writes one command and settles with its acknowledgement. A send is written again until it has one. */
function deliver({ web, document, secret, command, open, current, id, pending }: Delivery): Promise<CommandOutcome> {
  if (!web.current || !open()) return Promise.resolve('unavailable');
  const message = JSON.stringify({ ...command, version: 1, requestId: id, secret });
  const inject = () => {
    if (!current()) return;
    web.current?.injectJavaScript(
      `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptReceive?.(${message}); true;`,
    );
  };
  return new Promise((resolve) => {
    const settle = (outcome: CommandOutcome) => {
      clearTimeout(timeout);
      clearInterval(retry);
      pending.current.delete(id);
      resolve(outcome);
    };
    const retry = command.type === 'send' ? setInterval(inject, ACK_TIMEOUT) : undefined;
    const timeout = command.type === 'send' ? undefined : setTimeout(() => settle('timeout'), ACK_TIMEOUT);
    pending.current.set(id, { command, settle });
    try {
      inject();
    } catch {
      settle('unavailable');
    }
  });
}
