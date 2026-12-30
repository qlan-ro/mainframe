'use client';

import { AlertTriangleIcon, FolderGit2, ZapIcon } from 'lucide-react';
import { MessagePrimitive } from '@assistant-ui/react';
import { StateRow } from '@/features/shared/StateRow';
import { useChatExtras } from '../runtime/chat-extras';
import { cn } from '@/lib/utils';

import { CompactionLine } from './CompactionLine';
import { useMainframeMeta, useMessageId } from '../view-model/message-data';
import { MarkerBodyView } from '../tools/markers/MarkerBodyView';
import { MarkerPill } from '../tools/markers/MarkerPill';
import type { LoadedSkill } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { IdleCompactionMarker } from './IdleCompactionMarker';
import { ProviderSwitchMarker } from './ProviderSwitchMarker';

export function CompactionPill() {
  return (
    <CompactionLine data-testid="chat-compaction-pill">
      Context compacted · the agent continues from a summary
    </CompactionLine>
  );
}

const CLI_ERROR_RE = /^Unknown (?:command|skill):/i;

/** What went wrong with a new worktree: a sentence, then its reason. */
const WORKTREE_FAILURE = /^(Couldn’t (?:copy .+?|run .+? in the new worktree)\.) (.+)$/;

function SystemTextMarker({ text }: { text: string }) {
  const messageId = useMessageId();
  const [, what, why] = WORKTREE_FAILURE.exec(text) ?? [];
  if (what)
    return (
      <MarkerPill
        rowKey={`worktree:${messageId}`}
        testId="chat-worktree-failure"
        icon={FolderGit2}
        state="failed"
        label={what}
        reason={why}
      />
    );
  const isError = CLI_ERROR_RE.test(text);
  return (
    <div
      data-testid={isError ? 'chat-unknown-command' : 'chat-notice'}
      className={cn(
        'my-1.5 flex items-center gap-2 text-meta',
        isError ? 'justify-end text-fail' : 'text-muted-foreground',
      )}
    >
      {!isError && <AlertTriangleIcon aria-hidden className="size-4 shrink-0" />}
      {text}
    </div>
  );
}

/** A skill the user invoked: no call of the agent's stands for it. */
function SkillMarker({ skill, messageId }: { skill: LoadedSkill; messageId: string }) {
  return (
    <MarkerPill
      rowKey={`skill:${messageId}`}
      testId="chat-skill-loaded-pill"
      icon={ZapIcon}
      label="Used skill"
      target={`/${skill.skillName.replace(/^\//, '')}`}
      mono
      hint={skill.path || undefined}
    >
      {skill.content && (
        <MarkerBodyView id={messageId} body={{ type: 'skill', path: skill.path, content: skill.content, args: '' }} />
      )}
    </MarkerPill>
  );
}

/** The reason in a few words, or nothing when it takes the raw text to tell. */
function shortReason(text: string): string | undefined {
  if (/timed? ?out/i.test(text)) return 'The request timed out';
  const line = text.trim().replace(/\.$/, '');
  return line && line.length <= 80 && !/[\n{}<>/\\]|::/.test(line)
    ? `${line.charAt(0).toUpperCase()}${line.slice(1)}`
    : undefined;
}

function SegmentLoadError({ text, segmentId }: { text: string; segmentId: string }) {
  const extras = useChatExtras();
  const reason = shortReason(text);
  return (
    <div className="my-1.5 text-meta">
      <StateRow
        state="failed"
        message="Couldn’t load the earlier messages"
        reason={reason ?? 'The worker didn’t send them'}
        onRetry={async () => extras?.retrySegmentHistory(segmentId)}
        testId="chat-segment-retry"
      />
      {!reason && text.trim() && (
        <details className="text-muted-foreground">
          <summary data-testid="chat-history-details">Details</summary>
          {text}
        </details>
      )}
    </div>
  );
}

export function SystemMessage() {
  const messageId = useMessageId();
  const { isCompacted, compaction, skillLoaded, providerSwitch } = useMainframeMeta();

  let body = (
    <MessagePrimitive.Parts components={{ Text: ({ text }) => (text ? <SystemTextMarker text={text} /> : null) }} />
  );
  const segmentLoadErrorPrefix = 'segment-load-error-';
  if (messageId.startsWith(segmentLoadErrorPrefix)) {
    const segmentId = messageId.slice(segmentLoadErrorPrefix.length);
    body = (
      <MessagePrimitive.Parts
        components={{ Text: ({ text }) => <SegmentLoadError text={text} segmentId={segmentId} /> }}
      />
    );
  } else if (providerSwitch) body = <ProviderSwitchMarker marker={providerSwitch} />;
  else if (compaction?.origin === 'idle') body = <IdleCompactionMarker messageId={messageId} compaction={compaction} />;
  else if (isCompacted) body = <CompactionPill />;
  else if (skillLoaded) {
    body = <SkillMarker skill={skillLoaded} messageId={messageId} />;
  }

  return (
    <MessagePrimitive.Root data-testid="chat-system-message" data-message-id={messageId} className="py-0.5">
      {body}
    </MessagePrimitive.Root>
  );
}
