import type { ReactNode } from 'react';
import { timeMarker } from '@qlan-ro/mainframe-client-core/transcript/view-model/time-markers';
import { Checkpoint } from '@/features/chat/messages/Checkpoint';
import { Prose } from '@/features/chat/messages/turn/Prose';
import { ReadMoreBubble } from '@/features/chat/messages/ReadMoreBubble';
import { UserBubble } from '@/features/chat/messages/UserBubble';

/** When the agent began, as above the first message of a chat. */
export function StartedAt({ at }: { at: number | undefined }) {
  const label = at && timeMarker([{ createdAt: new Date(at) }], 0, true, new Date());
  if (!label) return null;
  return <Checkpoint className="mb-1 mf-tr-clock text-(--mf-tr-muted) tabular-nums">{label}</Checkpoint>;
}

interface TextProps {
  testId: string;
  source: string;
}

/** What an agent was asked, as the message that started it. */
export function AskedMessage({ testId, source }: TextProps) {
  if (source.trim() === '') return null;
  return (
    <div data-testid={testId} data-message-id={testId} className="-mr-(--mf-tr-outset) flex flex-col pt-1 pb-3">
      <UserBubble>
        <ReadMoreBubble measureText={source}>
          <Prose text={source} />
        </ReadMoreBubble>
      </UserBubble>
    </div>
  );
}

function Answer({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} data-message-id={testId} className="mf-prose mf-tr-answer mt-1.5 min-w-0">
      {children}
    </section>
  );
}

export function ProseAnswer({ testId, source }: TextProps) {
  if (source.trim() === '') return null;
  return (
    <Answer testId={testId}>
      <Prose text={source} />
    </Answer>
  );
}

/** Verbatim: neither Markdown nor HTML. */
export function TextAnswer({ testId, source }: TextProps) {
  if (source.trim() === '') return null;
  return (
    <Answer testId={testId}>
      <p className="break-words whitespace-pre-wrap">{source}</p>
    </Answer>
  );
}
