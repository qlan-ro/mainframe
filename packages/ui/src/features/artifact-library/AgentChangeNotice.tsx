/** Says that an agent changed the open draft, until the person undoes the change or keeps it. */
import { requestConfirm } from '@/lib/confirm-bridge';
import { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import type { ArtifactDraftAgentChange } from '@qlan-ro/mainframe-types';
import type { ArtifactDraft, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { Button } from '@/components/ui/button';
import { useNow } from '@/lib/use-now';
import { ActionError } from '../published-artifacts/Fields';
import { useAction } from '../published-artifacts/requests';
import { formatCompactTime } from '../sessions/compact-time';
import { ArtifactBanner } from './ArtifactBanner';
import { isStaleRevisionError } from './draft-files';
import { questionWorker, type DraftSource } from './draft-source';

interface Props {
  source: DraftSource;
  draft: ArtifactDraft;
  /** The worker's revision, when it is newer than the one on screen. */
  newer?: ArtifactDraftSummary;
  /** The person has unsaved text in this draft. */
  dirty: boolean;
  comparing: boolean;
  onCompare: () => void;
  onDecided: (draft: ArtifactDraft) => void;
  /** The draft moved on before the decision arrived. */
  onStale: () => void;
}

function useChatTitle({ chatTitle }: DraftSource, chatId: string) {
  const [read, setRead] = useState<{ chatId: string; title?: string }>();
  useEffect(() => {
    let current = true;
    chatTitle(chatId).then(
      (title) => {
        if (current) setRead({ chatId, title });
      },
      (e: unknown) => console.warn('[AgentChangeNotice] Could not read the chat', chatId, e),
    );
    return () => {
      current = false;
    };
  }, [chatTitle, chatId]);
  return read?.chatId === chatId ? read.title : undefined;
}

function useWho(source: DraftSource, { chatId, changedAt }: ArtifactDraftAgentChange) {
  const title = useChatTitle(source, chatId);
  const time = formatCompactTime(Date.parse(changedAt), useNow());
  return {
    who: title ? `The agent in “${title}”` : 'An agent',
    when: time === 'now' ? 'just now' : `${time} ago`,
  };
}

function useDecision({ source, draft, onDecided, onStale }: Props) {
  const action = useAction();
  const attempt = async (how: 'undo' | 'keep') => {
    try {
      onDecided(await source[how](draft.id, { expectedRevision: draft.revision }));
    } catch (e) {
      if (!isStaleRevisionError(e)) throw e;
      onStale();
      throw new Error('This draft changed again. Check it before you decide.');
    }
  };
  const decide = (how: 'undo' | 'keep') => void action.run(() => attempt(how));
  const askBoth = (anchor: HTMLElement) =>
    void requestConfirm({
      anchor,
      worker: questionWorker(source),
      title: 'Undo all changes, including your edits?',
      body: `The draft will return to rev ${draft.agentChange?.previousRevision}. Your later edits will be lost.`,
      action: () => attempt('undo'),
      confirmLabel: 'Undo all',
      pendingLabel: 'Undoing…',
      destructive: true,
      testid: 'artifact-agent-undo-both',
    });
  return { decide, askBoth, busy: action.busy, error: action.error };
}

function Decisions({ change, ...props }: Props & { change: ArtifactDraftAgentChange }) {
  const { decide, askBoth, busy, error } = useDecision(props);
  const { editedSince } = change;
  return (
    <>
      <ActionError error={error} />
      <Button
        size="xs"
        variant="ghost"
        data-testid="artifact-agent-compare"
        disabledReason={props.comparing ? 'You are comparing already' : undefined}
        onClick={props.onCompare}
      >
        Compare
      </Button>
      <Button
        size="xs"
        variant="ghost"
        data-testid="artifact-agent-undo"
        disabled={busy}
        disabledReason={props.dirty ? 'Save or discard your edits first' : undefined}
        onClick={(event) => (editedSince ? askBoth(event.currentTarget) : decide('undo'))}
      >
        {editedSince ? 'Undo all…' : 'Undo'}
      </Button>
      <Button
        size="xs"
        variant="outline"
        data-testid="artifact-agent-keep"
        disabled={busy}
        onClick={() => decide('keep')}
      >
        Keep
      </Button>
    </>
  );
}

function Notice({ change, ...props }: Props & { change: ArtifactDraftAgentChange }) {
  const count = props.draft.revision - change.previousRevision;
  const { who, when } = useWho(props.source, change);
  if (props.newer)
    return (
      <ArtifactBanner icon={Bot} testId="artifact-agent-change">
        {who} changed this draft {when}, while you were editing. Your unsaved text is kept. Save to compare the two.
      </ArtifactBanner>
    );
  return (
    <ArtifactBanner
      icon={Bot}
      testId="artifact-agent-change"
      actions={<Decisions key={change.changedAt} {...props} change={change} />}
    >
      {who} changed this draft {when}.{' '}
      {count > 1 && `Undo removes ${count} changes and restores rev ${change.previousRevision}.`}
      {change.editedSince && ' Undo also drops your edits.'}
      {props.dirty && ' Save or discard your unsaved text before you undo.'}
    </ArtifactBanner>
  );
}

export function AgentChangeNotice(props: Props) {
  const change = (props.newer ?? props.draft).agentChange;
  return change ? <Notice {...props} change={change} /> : null;
}
