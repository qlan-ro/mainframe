/**
 * The agent's own words: its answer, or a line between steps. The same element
 * either way, so a streaming line that becomes a step keeps its text node and
 * any selection in it.
 */
import { memo, useContext } from 'react';
import { TextMessagePartProvider } from '@assistant-ui/react';
import { Brain, ImagePlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatElapsedSeconds } from '../../format-duration';
import { MarkdownText } from '../../parts/markdown-text';
import { ReasoningText } from '../../parts/ReasoningText';
import { ZoomableImage } from '../../parts/ZoomableImage';
import type { TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { BotThreadName } from '../bot-thread-context';
import { RowDisclosure } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { useReasoningDuration } from './use-reasoning-duration';

export const TextUnit = memo(function TextUnit({
  unit,
  step = false,
  compact = step,
}: {
  unit: TurnUnit;
  step?: boolean;
  compact?: boolean;
}) {
  const { part } = unit;
  if (part.type === 'image') return <Picture src={part.image} />;
  if (part.type !== 'text') return null;
  return (
    <TextMessagePartProvider text={part.text} isRunning={part.status.type === 'running'}>
      <div
        data-search-item-id={unit.itemId}
        data-testid={step ? 'chat-step-text' : 'chat-answer'}
        className={cn('min-w-0 wrap-break-word mf-prose mf-tr-answer', compact ? 'mf-tr-step' : 'mt-1.5')}
      >
        <MarkdownText {...part} />
      </div>
    </TextMessagePartProvider>
  );
});

/** A part of a turn's answer. A bot's name stands above where it starts, and the space after opened steps above both. */
export function AnswerUnit({ unit, starts, afterSteps }: { unit: TurnUnit; starts: boolean; afterSteps: boolean }) {
  const name = useContext(BotThreadName);
  return (
    <div className={cn('min-w-0', afterSteps && 'mf-tr-after-steps')}>
      {name && starts && <p className="text-body font-medium">{name}</p>}
      <TextUnit unit={unit} />
    </div>
  );
}

/** A picture the agent made between steps (Codex image generation, which is no tool call). */
export function ImageRow({ unit }: { unit: TurnUnit }) {
  if (unit.part.type !== 'image') return null;
  return (
    <RowDisclosure
      rowKey={unit.key}
      testId={`chat-image-${unit.messageId}-${unit.index}`}
      name="Generated image"
      icon={<RowGlyph icon={ImagePlus} status="success" />}
      verb="Generated image"
      receipt="1 image"
      output
    >
      <ZoomableImage
        src={unit.part.image}
        className="size-30 max-w-full rounded-[8px] border border-border bg-queue-well object-contain"
      />
    </RowDisclosure>
  );
}

const Picture = ({ src }: { src: string }) => (
  <ZoomableImage src={src} className="max-h-80 max-w-full rounded-md border border-border object-contain" />
);

/**
 * A thought, as shadcn Trace's Reasoning pattern: "Thinking" sweeping while it runs, then "Thought 12s". It stays
 * collapsed until the viewer opens it (owner's decision, 2026-11-26), and it can't open until it has words.
 */
export function ThoughtRow({ unit }: { unit: TurnUnit }) {
  const { part } = unit;
  const running = part.status.type === 'running';
  const seconds = useReasoningDuration(unit.key, running);
  if (part.type !== 'reasoning') return null;
  const verb = running ? 'Thinking' : 'Thought';
  const took = running || seconds === undefined ? undefined : formatElapsedSeconds(seconds);
  return (
    <RowDisclosure
      rowKey={unit.key}
      testId={`chat-thought-${unit.messageId}-${unit.index}`}
      name={took ? `${verb} for ${took}` : verb}
      statusWord=""
      status={running ? 'running' : undefined}
      icon={<Brain aria-hidden />}
      verb={verb}
      receipt={took}
    >
      {part.text.trim() ? (
        <TextMessagePartProvider text={part.text} isRunning={running}>
          <p className="text-sm wrap-break-word whitespace-pre-wrap text-muted-foreground">
            <ReasoningText />
          </p>
        </TextMessagePartProvider>
      ) : undefined}
    </RowDisclosure>
  );
}
