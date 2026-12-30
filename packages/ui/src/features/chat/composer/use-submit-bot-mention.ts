'use client';

import { useRef, useState } from 'react';
import type { ConsultDraftChoice, FileReference } from '@qlan-ro/mainframe-types';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { useAui, useAuiState } from '@assistant-ui/react';
import { mainframeUserInlineFormatter } from '../messages/user-directives';
import { emitUserSent } from '../controller/user-sent';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { forgetBot, recallBot } from './bot-mention-memory';
import { ConsultRefused, useBotMentions } from './bot-mentions';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { readDraft } from '../runtime/take-drafts';
import { bringAside } from '../outbox/aside';
import { composerOnly, isEmptyDraft } from '../runtime/draft-stash';
import type { BotMentionDraft } from './lexical/bot-mention-draft';
import type { LexicalComposerBridge } from './lexical/lexical-bridge';
import { readLiveComposerState } from './read-live-composer-state';
import { chosenFileFor, useFileReferences } from '../file-reference/file-reference-store';
import { referenceRefusal } from '../file-reference/submit-guard';
import type { SubmitComposition } from './send/use-submit-composition';

const ONLY_A_QUESTION = 'Remove attachments, quotes, notes and references before you ask a bot.';

function hasExtraContent(threadId: string) {
  const draft = composerOnly(readDraft(threadId, []));
  return !isEmptyDraft({ ...draft, rest: draft.rest && { ...draft.rest, file: undefined } });
}

function hasReferences(draft: BotMentionDraft) {
  return (
    draft.hasReferences || mainframeUserInlineFormatter.parse(draft.question).some(({ kind }) => kind === 'mention')
  );
}

function failureMessage(error: unknown) {
  if (error instanceof ConsultRefused || error instanceof NotSentError) return error.message;
  return error instanceof ApiRequestError && [400, 404, 409, 413].includes(error.status)
    ? error.message
    : 'Couldn’t send your question. Try again.';
}

type Failure = { draft: BotMentionDraft | null; choice?: ConsultDraftChoice; message: string; text?: string };

async function sendQuestion(
  mentions: NonNullable<ReturnType<typeof useBotMentions>>,
  botId: string,
  question: string,
  choice?: ConsultDraftChoice,
  file?: FileReference,
) {
  const draft = choice && {
    id: choice.id,
    origin: choice.origin,
    projectId: choice.projectId,
    revision: choice.revision,
  };
  if (file) await mentions.onConsult(botId, question, draft, file);
  else if (draft) await mentions.onConsult(botId, question, draft);
  else await mentions.onConsult(botId, question);
  if (choice) mentions.select();
}

type Mentions = NonNullable<ReturnType<typeof useBotMentions>>;
function useConsult(bridge: LexicalComposerBridge | null) {
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  function run(
    mentions: Mentions,
    draft: BotMentionDraft,
    send: () => Promise<void>,
    reject: (message: string) => void,
  ) {
    pendingRef.current = true;
    setPending(true);
    const unsubscribe =
      mentions.cancelReview &&
      bridge?.subscribe(() => {
        if (bridge.getBotDraft() !== draft) mentions.cancelReview?.();
      });

    void send()
      .catch((error) => reject(failureMessage(error)))
      .finally(() => {
        unsubscribe?.();
        pendingRef.current = false;
        setPending(false);
      });
  }
  return { pending, busy: () => pendingRef.current, run };
}

function consultTarget(mentions: Mentions, draft: BotMentionDraft, threadId: string, attachments: number) {
  const target = draft.targets[0];
  const bot = target && mentions.bots.find(({ id }) => id === target.id);
  if (!bot || bot.shared !== target?.shared || draft.targets.length !== 1)
    return 'Remove the bot mention and choose an available bot again.';
  if (attachments || hasExtraContent(threadId) || hasReferences(draft)) return ONLY_A_QUESTION;
  if (!draft.question) return 'Add a question for the bot.';
  const selected = mentions.selection;
  const sharedSend = bot.shared ? mentions.onSharedConsult : undefined;
  if (bot.shared && !sharedSend) return 'Choose one of your own bots to ask here.';
  const choice = selected?.key === target.key ? selected.choice : undefined;
  if (bot.shared && choice) return 'Remove private drafts before asking a shared bot.';
  if (choice?.cloud) return 'Cloud drafts cannot be sent to a private bot.';
  const chosen = chosenFileFor(threadId);
  if (chosen && (bot.shared || !mentions.fileReferences))
    return 'Remove the file reference: it goes only to a private bot.';
  const refusal = chosen && referenceRefusal(threadId, chosen);
  if (refusal) return refusal;

  return { bot, sharedSend, chosen, choice };
}

function confirmOrdinary(threadId: string | undefined, text: string) {
  if (!threadId) return;
  const unconfirmed = recallBot(threadId, text);
  if (unconfirmed) return `Choose ${unconfirmed.label} again, or delete it to send this as an ordinary message.`;
  forgetBot(threadId);
}

export function useSubmitBotMention(bridge: LexicalComposerBridge | null, send: SubmitComposition) {
  const mentions = useBotMentions();
  const aui = useAui();
  const threadId = useActiveThreadId();
  const { pending, busy, run } = useConsult(bridge);
  const [failure, setFailure] = useState<Failure | null>(null);
  const selected = mentions?.selection;
  const text = useAuiState((s) => s.composer.text);

  const submit: SubmitComposition = (mode) => {
    if (busy()) return;
    const composer = aui.composer.__internal_getRuntime?.() ?? aui.composer;
    const draft = bridge?.getBotDraft() ?? null;
    const reject = (message: string) => setFailure({ draft, choice: selected?.choice, message, text });
    if (!draft) {
      const warning = confirmOrdinary(threadId, readLiveComposerState(composer).text);
      return warning ? reject(warning) : send(mode);
    }
    if (!mentions) return reject('Remove the bot mention and choose an available bot again.');
    const state = readLiveComposerState(composer);
    if (state.text !== draft.text) return;
    if (!threadId) return reject(ONLY_A_QUESTION);
    const target = consultTarget(mentions, draft, threadId, state.attachments.length);
    if (typeof target === 'string') return reject(target);
    const { bot, sharedSend, choice, chosen } = target;

    const here = watchPlace(threadId);
    setFailure(null);
    const consult = async () => {
      if (sharedSend) await sharedSend(bot.id, draft.question);
      else await sendQuestion(mentions, bot.id, draft.question, choice, chosen?.reference);
      if (!here()) return;
      emitUserSent([threadId]);
      if (chosen) useFileReferences.getState().clear(threadId, chosen);
      if (bridge?.getBotDraft() === draft && readLiveComposerState(composer).text === state.text) {
        forgetBot(threadId);
        composer.setText('');
        bringAside(chatControllerRegistry.get(threadId)?.getDaemonId() ?? threadId);
      }
    };
    run(mentions, draft, consult, reject);
  };
  const current = failure && failure.choice === selected?.choice && (failure.draft || failure.text === text);
  return { submit, pending, failure: current ? failure : null };
}
