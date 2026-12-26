import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { useInputLevel } from './platform/input-level';

/** The app's voice mark, as lines of `[x, height]` in a 24 px box. */
const LINES = [
  [2, 3],
  [6, 11],
  [10, 18],
  [14, 7],
  [18, 13],
  [22, 3],
] as const;
const DOT = 1;

/** Speech is quiet as a number: a root lifts it into the range the eye can see. */
const loudness = (level: number) => Math.min(1, Math.sqrt(level * 8));

/** The voice mark, whose lines grow and shrink with what the microphone hears. Without a reading it stands still. */
export function VoiceLines({ className }: { className?: string }) {
  const level = useInputLevel((s) => s.reading?.level);
  return (
    <svg
      aria-hidden
      data-testid="voice-lines"
      viewBox="0 0 24 24"
      strokeWidth={2}
      strokeLinecap="round"
      className={cn('stroke-current', className)}
    >
      {LINES.map(([x, height]) => {
        const scale = level === undefined ? 1 : Math.max(DOT / height, loudness(level));
        return (
          <line
            key={x}
            x1={x}
            x2={x}
            y1={12 - height / 2}
            y2={12 + height / 2}
            style={{ '--voice-line': scale } as CSSProperties}
            className="origin-center motion-safe:scale-y-(--voice-line) motion-safe:transition-[scale] motion-safe:duration-100"
          />
        );
      })}
    </svg>
  );
}
