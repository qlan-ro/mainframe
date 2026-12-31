'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ConsultDraftChoice, FileReference } from '@qlan-ro/mainframe-types';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { useAui, useAuiState, type Attachment } from '@assistant-ui/react';
import { mainframeUserInlineFormatter } from '../messages/user-directives';
import { emitUserSent } from '../controller/user-sent';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { forgetBot, recallBot } from './bot-mention-memory';
import { ConsultRefused, useBotMentions } from './bot-mentions';
import { watchBox } from '@/features/sessions/new-thread/draft-place';
import { chatIdOf } from '@/features/sessions/new-thread/unsent-in-chat';
import { getDraftConfig } from '@/features/sessions/runtime/draft-config';
import { isBoxEmpty, readDraft } from '../runtime/take-drafts';
import { bringAside } from '../outbox/aside';
import { clearOpen } from '../outbox/open-composers';
import { composerOnly, isEmptyDraft, takeStash } from '../runtime/draft-stash';
import type { UploadAttachmentItem } from '@/lib/api/attachments';
import { isAttachmentUnready, toCompleteAttachment, toUploadItems } from './attachment-adapter';
import { composeDraft, referenceId, taskId } from './draft-content/compose-message';
import { draftItemsOf, useDraftContent } from './draft-content/draft-content-store';
import { itemsOf } from './draft-content/draft-rest';
import { emptyComposer } from './send/outgoing-draft';
import type { BotMentionDraft } from './lexical/bot-mention-draft';
import type { LexicalComposerBridge } from './lexical/lexical-bridge';
import { readLiveComposerState } from './read-live-composer-state';
import { chosenFileFor, useFileReferences } from '../file-reference/file-reference-store';
import { referenceRefusal } from '../file-reference/submit-guard';
import { useCheckedNotes, useHasDraft, type SubmitComposition } from './send/use-submit-composition';

type LiveAttachments = readonly Attachment[];

const ONLY_A_QUESTION = 'Remove attachments, quotes, notes and references before you ask a bot.';

/** The question with the task, quotes, notes and files beside it, as a message to a session carries them. */
function readQuestion(threadId: string, question: string, attachments: LiveAttachments) {
  const { rest, setup, incomplete } = readDraft(threadId, []);
  const task = setup?.task;
  const items = itemsOf(rest);
  const files = attachments.map(({ id, name, type }) => ({ id, name, image: type === 'image' }));
  const composed = composeDraft(question, rest?.bound.references ?? {}, items, {
    files,
    targets: [...(task ? [taskId(task)] : []), ...(rest?.file ? [referenceId(rest.file)] : [])],
    prompt: task?.prompt,
  });
  const all = [...composed.attachments, ...attachments.map(toCompleteAttachment)];
  const uploads = toUploadItems(all);
  return { text: composed.body.trim(), uploads, complete: !incomplete && uploads.length === all.length };
}

/** Starting the session takes the task's card away. A question that then fails leaves the task as a quote. */
async function keepingTask(threadId: string, here: () => boolean, send: () => Promise<void>) {
  const task = getDraftConfig(threadId)?.task;
  try {
    await send();
  } catch (error) {
    if (task && here() && !getDraftConfig(threadId)) {
      const content = useDraftContent.getState();
      const note = draftItemsOf(threadId).find(({ id }) => id === taskId(task));
      if (note) content.remove(threadId, note.id);
      content.add(threadId, [{ kind: 'quote', quote: task.prompt, note: note?.note ?? '' }], true);
    }
    throw error;
  }
}

function hasExtraContent(threadId: string) {
  const draft = composerOnly(readDraft(threadId, []));
  return !isEmptyDraft({ ...draft, rest: draft.rest && { ...draft.rest, file: undefined } });
}

/** What the thread's own message box holds, also while another one is on screen. */
function boxNow(threadId: string) {
  const { text, attachments, rest } = readDraft(threadId);
  const files = attachments.map(({ name, size }) => [name, size]);
  return JSON.stringify([text, recallBot(threadId, text), files, itemsOf(rest)]);
}

function hasReferences(draft: BotMentionDraft) {
  return (
    draft.hasReferences || mainframeUserInlineFormatter.parse(draft.question).some(({ kind }) => kind === 'mention')
  );
}

export function failureMessage(error: unknown) {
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
  uploads: UploadAttachmentItem[] = [],
) {
  const draft = choice && {
    id: choice.id,
    origin: choice.origin,
    projectId: choice.projectId,
    revision: choice.revision,
  };
  if (uploads.length) await mentions.onConsult(botId, question, draft, file, uploads);
  else if (file) await mentions.onConsult(botId, question, draft, file);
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

function consultTarget(mentions: Mentions, draft: BotMentionDraft, threadId: string, attachments: LiveAttachments) {
  const target = draft.targets[0];
  const bot = target && mentions.bots.find(({ id }) => id === target.id);
  if (!bot || bot.shared !== target?.shared || draft.targets.length !== 1)
    return 'Remove the bot mention and choose an available bot again.';
  const takesContent = mentions.takesContent && !bot.shared && !bot.worker;
  const hasMore = attachments.length > 0 || hasExtraContent(threadId) || hasReferences(draft);
  if (hasMore && !takesContent) return ONLY_A_QUESTION;
  if (attachments.some(isAttachmentUnready)) return 'Wait until the file is read, or remove it.';
  if (!draft.question && !(mentions.textOptional && hasMore)) return 'Add a question for the bot.';
  const selected = mentions.selection;
  const sharedSend = bot.shared ? mentions.onSharedConsult : undefined;
  if (bot.shared && !sharedSend) return 'Choose one of your own bots to ask here.';
  const choice = selected?.key === target.key ? selected.choice : undefined;
  if (bot.shared && choice) return 'Remove private drafts before asking a shared bot.';
  if (choice?.cloud) return 'Cloud drafts cannot be sent to a private bot.';
  const chosen = chosenFileFor(threadId);
  if (chosen && !takesContent) return 'Remove the file reference: it goes only to a private bot on this worker.';
  const refusal = chosen && referenceRefusal(threadId, chosen);
  if (refusal) return refusal;

  const { complete, ...question } = readQuestion(threadId, draft.question, attachments);
  if (!complete) return 'One of the files couldn’t be read. Remove it.';
  return { bot, sharedSend, chosen, choice, question };
}

function confirmOrdinary(threadId: string | undefined, text: string) {
  if (!threadId) return;
  const unconfirmed = recallBot(threadId, text);
  if (unconfirmed) return `Choose ${unconfirmed.label} again, or delete it to send this as an ordinary message.`;
  forgetBot(threadId);
}

type Reject = (draft: BotMentionDraft | null, message: string) => void;

const composerNow = (composer: ReturnType<typeof useAui>['composer']) =>
  readLiveComposerState(composer.__internal_getRuntime?.() ?? composer);

function useAskBot(bridge: LexicalComposerBridge | null, reject: Reject, clear: () => void) {
  const mentions = useBotMentions();
  const { composer } = useAui();
  const threadId = useActiveThreadId();
  const { pending, busy, run } = useConsult(bridge);

  const ask = useCheckedNotes(threadId, () => {
    const draft = bridge?.getBotDraft();
    if (!draft || !threadId) return;
    if (!mentions) return reject(draft, 'Remove the bot mention and choose an available bot again.');
    const state = composerNow(composer);
    if (state.text !== draft.text) return;
    const target = consultTarget(mentions, draft, threadId, state.attachments);
    if (typeof target === 'string') return reject(draft, target);
    const { bot, sharedSend, choice, chosen, question } = target;

    const here = watchBox(threadId);
    const sent = boxNow(threadId);
    clear();
    const consult = async () => {
      if (sharedSend) await sharedSend(bot.id, draft.question);
      else await sendQuestion(mentions, bot.id, question.text, choice, chosen?.reference, question.uploads);
      if (!here()) return;
      emitUserSent([threadId]);
      if (chosen) useFileReferences.getState().clear(threadId, chosen);
      if (boxNow(threadId) !== sent) return;
      const chat = chatIdOf(threadId) ?? threadId;
      const reset = () => {
        takeStash(threadId);
        clearOpen(threadId);
      };
      forgetBot(threadId);
      emptyComposer(threadId, { reset }, { chosen }, chat);
      bringAside(chat);
    };
    run(
      mentions,
      draft,
      () => keepingTask(threadId, here, consult),
      (message) => reject(draft, message),
    );
  });
  return { ask, pending, busy };
}

/** Not on mount: a draft that waited off screen comes back only after that. A switch also shows an empty box for a moment. */
function useEmptied(threadId: string | undefined) {
  const mentions = useBotMentions();
  const filled = useHasDraft();
  const filledThread = useRef<string>(undefined);
  const emptied = useEffectEvent(() => mentions?.onEmptied?.());
  useEffect(() => {
    if (!filled && threadId && filledThread.current === threadId && isBoxEmpty(threadId)) emptied();
    filledThread.current = filled ? threadId : undefined;
  }, [filled, threadId]);
}

export function useSubmitBotMention(bridge: LexicalComposerBridge | null, send: SubmitComposition) {
  const choice = useBotMentions()?.selection?.choice;
  const { composer } = useAui();
  const threadId = useActiveThreadId();
  const [failure, setFailure] = useState<Failure | null>(null);
  const text = useAuiState((s) => s.composer.text);
  const reject: Reject = (draft, message) => setFailure({ draft, choice, message, text });
  const { ask, pending, busy } = useAskBot(bridge, reject, () => setFailure(null));
  useEmptied(threadId);

  const submit: SubmitComposition = (mode) => {
    if (busy()) return;
    const draft = bridge?.getBotDraft() ?? null;
    if (!draft) {
      const warning = confirmOrdinary(threadId, composerNow(composer).text);
      return warning ? reject(null, warning) : send(mode);
    }
    if (!threadId) return reject(draft, ONLY_A_QUESTION);
    ask(mode);
  };
  const current = failure && failure.choice === choice && (failure.draft || failure.text === text);
  return { submit, pending, failure: current ? failure : null };
}
