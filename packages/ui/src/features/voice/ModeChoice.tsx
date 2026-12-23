import { useId } from 'react';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

const MODES: readonly { readonly mode: VoiceMode; readonly name: string; readonly text: string }[] = [
  {
    mode: 'live',
    name: 'Live',
    text: 'A voice talks with you and sums up what the agent says. It listens the whole time. About $0.05 a minute.',
  },
  {
    mode: 'exact',
    name: 'Exact',
    text: 'You press to talk, and this computer reads the answer word for word. Under $0.01 a minute.',
  },
];

interface Props {
  mode: VoiceMode;
  change: (mode: VoiceMode) => void;
  testId: string;
}

export function ModeChoice({ mode, change, testId }: Props) {
  const id = useId();
  return (
    <RadioGroup value={mode} onValueChange={(next) => change(next === 'exact' ? 'exact' : 'live')} aria-label="Mode">
      {MODES.map(({ mode: value, name, text }) => (
        <div key={value} className="flex items-start gap-2.5">
          <RadioGroupItem value={value} id={`${id}-${value}`} data-testid={`${testId}-${value}`} className="mt-0.5" />
          <Label htmlFor={`${id}-${value}`} className="grid gap-0.5 font-normal">
            <span className="text-sm font-medium">{name}</span>
            <span className="text-meta leading-relaxed text-muted-foreground">{text}</span>
          </Label>
        </div>
      ))}
    </RadioGroup>
  );
}
