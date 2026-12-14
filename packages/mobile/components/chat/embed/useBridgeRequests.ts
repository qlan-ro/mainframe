import { useCallback, useEffect, useRef } from 'react';
import type { WebView } from 'react-native-webview';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { EmbedComposerCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { commandDiagnostic, type CommandOutcome } from '../../../lib/transcript-bridge';

type BridgeCommand = EmbedComposerCommand | { type: 'init'; config: object } | { type: 'open-chat'; chatId: string };

type Pending = { id: string; resolve: (outcome: CommandOutcome) => void; done: Promise<CommandOutcome> };
type Acknowledge = (id: string, outcome: CommandOutcome) => void;

const REPLY_WAIT_MS = 35000;

/** A send is injected again until the page answers; any other command times out instead. */
function startPending(id: string, send: boolean, inject: () => void, acknowledge: Acknowledge): Pending {
  let finish!: (outcome: CommandOutcome) => void;
  const done = new Promise<CommandOutcome>((resolve) => {
    finish = resolve;
  });
  const retry = send ? setInterval(inject, REPLY_WAIT_MS) : undefined;
  const timeout = send ? undefined : setTimeout(() => acknowledge(id, 'timeout'), REPLY_WAIT_MS);
  const resolve = (outcome: CommandOutcome) => {
    clearTimeout(timeout);
    clearInterval(retry);
    finish(outcome);
  };
  return { id, done, resolve };
}

function settle(command: BridgeCommand, outcome: CommandOutcome, started: number) {
  if (outcome === 'queued_message_gone') throw new ApiRequestError('Conflict', [], 409, outcome);
  if (outcome === 'page-reset' && command.type === 'send') throw new UnconfirmedSend();
  return commandDiagnostic(command.type, outcome, started);
}

export function useBridgeRequests(document: string, generation: string) {
  const web = useRef<WebView<unknown>>(null);
  const sequence = useRef(0);
  const pending = useRef<Pending | null>(null);

  useEffect(
    () => () => {
      pending.current?.resolve('page-reset');
      pending.current = null;
    },
    [generation],
  );

  const acknowledge: Acknowledge = (id, outcome) => {
    if (pending.current?.id !== id) return;
    const { resolve } = pending.current;
    pending.current = null;
    resolve(outcome);
  };

  const request = useCallback(
    async (command: BridgeCommand, active: () => boolean = () => true): Promise<CommandOutcome> => {
      while (pending.current && active()) await pending.current.done;
      const started = Date.now();
      if (!web.current || !active()) return commandDiagnostic(command.type, 'unavailable', started);
      const id = String(++sequence.current);
      const message = JSON.stringify({ ...command, version: 1, requestId: id });
      const inject = () =>
        web.current?.injectJavaScript(
          `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptReceive?.(${message}); true;`,
        );
      const { done } = (pending.current = startPending(id, command.type === 'send', inject, acknowledge));
      try {
        inject();
      } catch {
        acknowledge(id, 'unavailable');
      }
      return settle(command, await done, started);
    },
    [document],
  );

  return { web, request, acknowledge };
}
