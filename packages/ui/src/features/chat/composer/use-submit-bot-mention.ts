'use client';

import { useRef, useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { mainframeUserInlineFormatter } from '../messages/user-directives';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { useBotMentions } from './bot-mentions';
import { draftItemsOf } from './draft-content/draft-content-store';
import type { BotMentionDraft } from './lexical/bot-mention-draft';
import type { LexicalComposerBridge } from './lexical/lexical-bridge';
import { readLiveComposerState } from './read-live-composer-state';
import { useComposerSegments } from './segments/segment-store';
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

export function useSubmitBotMention(bridge: LexicalComposerBridge | null, send: SubmitComposition) {
  const mentions = useBotMentions();
  const aui = useAui();
  const threadId = useActiveThreadId();
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ draft: BotMentionDraft; message: string } | null>(null);

  const submit: SubmitComposition = (mode) => {
    if (pendingRef.current) return;
    const draft = bridge?.getBotDraft();
    if (!draft) return send(mode);
    const reject = (message: string) => setFailure({ draft, message });
    const target = draft.targets[0];
    const bot = target && mentions?.bots.find(({ id }) => id === target.id);
    if (!mentions || !bot || bot.shared !== target?.shared || draft.targets.length !== 1) {
      return reject('Remove the bot mention and choose an available bot again.');
    }

    const composer = aui.composer.__internal_getRuntime?.() ?? aui.composer;
    const state = readLiveComposerState(composer);
    if (state.text !== draft.text) return;
    if (!threadId || state.attachments.length || hasExtraContent(threadId) || hasReferences(draft)) {
      return reject('Remove attachments, quotes, and references before sending a bot consult.');
    }
    if (!draft.question) return reject('Add a question for the bot.');

    pendingRef.current = true;
    setPending(true);
    setFailure(null);
    void (async () => {
      try {
        await mentions.onConsult(bot.id, draft.question);
        if (bridge?.getBotDraft() === draft && readLiveComposerState(composer).text === state.text)
          composer.setText('');
      } catch {
        reject('Could not send the bot consult. Try again.');
      } finally {
        pendingRef.current = false;
        setPending(false);
      }
    })();
  };

  return { submit, pending, failure };
}
