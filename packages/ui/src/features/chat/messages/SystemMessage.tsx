'use client';

import { AlertTriangleIcon, Minimize2Icon, ZapIcon } from 'lucide-react';
import { MessagePrimitive } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { useChatExtras } from '../runtime/chat-extras';
import { cn } from '@/lib/utils';
import { Checkpoint } from './Checkpoint';
import { useMainframeMeta, useMessageId } from '../view-model/message-data';
import { MarkerBodyView } from '../tools/markers/MarkerBodyView';
import { MarkerPill } from '../tools/markers/MarkerPill';
import type { LoadedSkill } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { IdleCompactionMarker } from './IdleCompactionMarker';
import { ProviderSwitchMarker } from './ProviderSwitchMarker';

export function CompactionPill() {
  return (
    <Checkpoint
      data-testid="chat-compaction-pill"
      className="mf-tr-divider select-none"
      iconClassName="size-3"
      icon={<Minimize2Icon className="size-3" strokeWidth={1.5} />}
    >
      Context compacted
    </Checkpoint>
  );
}

const CLI_ERROR_RE = /^Unknown (?:command|skill):/i;

function SystemTextMarker({ text }: { text: string }) {
  const isError = CLI_ERROR_RE.test(text);
  const Icon = isError ? AlertTriangleIcon : ZapIcon;
  return (
    <Checkpoint className={cn('my-1.5 select-none', isError && 'text-fail')} icon={<Icon />}>
      {text}
    </Checkpoint>
  );
}

/** A skill the user invoked: no call of the agent's stands for it. */
function SkillMarker({ skill, messageId }: { skill: LoadedSkill; messageId: string }) {
  const lines = skill.content ? skill.content.replace(/\n$/, '').split('\n').length : 0;
  return (
    <MarkerPill
      rowKey={`skill:${messageId}`}
      testId="chat-skill-loaded-pill"
      icon={ZapIcon}
      label="Used skill"
      target={`/${skill.skillName.replace(/^\//, '')}`}
      mono
      receipt={lines ? `${lines} ${lines === 1 ? 'line' : 'lines'}` : undefined}
      hint={skill.path || undefined}
    >
      {skill.content && (
        <MarkerBodyView id={messageId} body={{ type: 'skill', path: skill.path, content: skill.content, args: '' }} />
      )}
    </MarkerPill>
  );
}

function SegmentLoadError({ text, segmentId }: { text: string; segmentId: string }) {
  const extras = useChatExtras();
  return (
    <Checkpoint
      className="my-1.5 text-fail"
      icon={<AlertTriangleIcon />}
      action={
        extras && (
          <Button
            className="shrink-0"
            variant="outline"
            size="sm"
            onClick={() => void extras.retrySegmentHistory(segmentId)}
          >
            Retry
          </Button>
        )
      }
    >
      Couldn’t load segment history. {text}
    </Checkpoint>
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
