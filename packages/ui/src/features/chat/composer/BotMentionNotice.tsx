import type { BotMentionDraft } from './lexical/bot-mention-draft';
import { useBotMentionDraft, type LexicalComposerBridge } from './lexical/lexical-bridge';

export function BotMentionNotice({
  bridge,
  pending,
  failure,
}: {
  bridge: LexicalComposerBridge | null;
  pending: boolean;
  failure: { draft: BotMentionDraft; message: string } | null;
}) {
  const draft = useBotMentionDraft(bridge);
  if (!draft) return null;
  return (
    <div className="space-y-0.5 px-1 pb-1 text-xs text-muted-foreground" aria-live="polite">
      {draft.targets.some(({ shared }) => shared) && <p>Project members can read this question.</p>}
      {pending && <p>Sending bot consult…</p>}
      {failure?.draft === draft && (
        <p className="text-fail" role="alert">
          {failure.message}
        </p>
      )}
    </div>
  );
}
