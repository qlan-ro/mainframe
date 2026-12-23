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
import { draftItemsOf } from './draft-content/draft-content-store';
import type { BotMentionDraft } from './lexical/bot-mention-draft';
import type { LexicalComposerBridge } from './lexical/lexical-bridge';
import { readLiveComposerState } from './read-live-composer-state';
import { useComposerSegments } from './segments/segment-store';
import { chosenFileFor, useFileReferences } from '../file-reference/file-reference-store';
import { referenceRefusal } from '../file-reference/submit-guard';
import type { SubmitComposition } from './segments/use-submit-composition';

function hasExtraContent(threadId: string) {
  const segments = useComposerSegments.getState().byThread[threadId];
  return (
    draftItemsOf(threadId).length > 0 ||
    !!segments?.liveQuote ||
    !!segments?.committed.some(({ quote, text }) => quote || text.trim())
  );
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
    : 'Could not send the bot consult. Try again.';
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

export function useSubmitBotMention(bridge: LexicalComposerBridge | null, send: SubmitComposition) {
  const mentions = useBotMentions();
  const aui = useAui();
  const threadId = useActiveThreadId();
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const selected = mentions?.selection;
  const text = useAuiState((s) => s.composer.text);

  const submit: SubmitComposition = (mode) => {
    if (pendingRef.current) return;
    const composer = aui.composer.__internal_getRuntime?.() ?? aui.composer;
    const draft = bridge?.getBotDraft() ?? null;
    const reject = (message: string) => setFailure({ draft, choice: selected?.choice, message, text });
    if (!draft) {
      const unconfirmed = threadId && recallBot(threadId, readLiveComposerState(composer).text);
      if (unconfirmed)
        return reject(`Choose ${unconfirmed.label} again, or delete it to send this as an ordinary message.`);
      if (threadId) forgetBot(threadId);
      return send(mode);
    }
    const target = draft.targets[0];
    const bot = target && mentions?.bots.find(({ id }) => id === target.id);
    if (!mentions || !bot || bot.shared !== target?.shared || draft.targets.length !== 1) {
      return reject('Remove the bot mention and choose an available bot again.');
    }

    const state = readLiveComposerState(composer);
    if (state.text !== draft.text) return;
    if (!threadId || state.attachments.length || hasExtraContent(threadId) || hasReferences(draft)) {
      return reject('Remove attachments, quotes, and references before sending a bot consult.');
    }
    if (!draft.question) return reject('Add a question for the bot.');

    const sharedSend = bot.shared ? mentions.onSharedConsult : undefined;
    if (bot.shared && !sharedSend) return reject('Choose a private bot for a consult.');
    const choice = selected?.key === target.key ? selected.choice : undefined;
    if (bot.shared && choice) return reject('Remove private drafts before asking a shared bot.');
    if (choice?.cloud) return reject('Cloud drafts cannot be sent to a private bot.');
    const chosen = chosenFileFor(threadId);
    if (chosen && (bot.shared || !mentions.fileReferences))
      return reject('Remove the file reference: it goes only to a private bot.');
    const refusal = chosen && referenceRefusal(threadId, chosen);
    if (refusal) return reject(refusal);
    pendingRef.current = true;
    setPending(true);
    setFailure(null);
    const unsubscribe =
      mentions.cancelReview &&
      bridge?.subscribe(() => {
        if (bridge.getBotDraft() !== draft) mentions.cancelReview?.();
      });
    void (async () => {
      try {
        if (sharedSend) await sharedSend(bot.id, draft.question);
        else await sendQuestion(mentions, bot.id, draft.question, choice, chosen?.reference);
        emitUserSent([threadId]);
        if (chosen) useFileReferences.getState().clear(threadId, chosen);
        if (bridge?.getBotDraft() === draft && readLiveComposerState(composer).text === state.text) {
          forgetBot(threadId);
          composer.setText('');
        }
      } catch (error) {
        reject(failureMessage(error));
      } finally {
        unsubscribe?.();
        pendingRef.current = false;
        setPending(false);
      }
    })();
  };

  const current = failure && failure.choice === selected?.choice && (failure.draft || failure.text === text);
  return { submit, pending, failure: current ? failure : null };
}
