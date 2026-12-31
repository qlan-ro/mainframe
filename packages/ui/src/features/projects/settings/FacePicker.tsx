import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { BotFace as Face } from '@qlan-ro/mainframe-types';
import { BotFace } from '@/components/ui/bot-face';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupTile } from '@/components/ui/radio-group';
import { mfToast } from '@/lib/toast';
import { useBotFace } from '../known-faces';
import { pickFace } from './bot-actions';
import type { BotRow } from './bot-rows';

const CHOICES: readonly (readonly [Face, string])[] = [
  ['pip', 'Blue face'],
  ['milo', 'Green face'],
  ['sunny', 'Orange face'],
  ['nova', 'Red face'],
  ['dash', 'Purple face'],
];

/** The face beside a bot's name in its settings. A press offers the others, unless the bot can't be changed here. */
export function FacePicker({ row, changed }: { row: BotRow; changed: () => void }) {
  const face = useBotFace(row.id);
  const [open, setOpen] = useState(false);
  if (!row.bot || row.blocked) return <BotFace face={face} size={32} />;
  async function pick(next: Face) {
    try {
      await pickFace(row, next);
      changed();
    } catch (error) {
      mfToast.error(`Couldn’t change the face of ${row.name}`, {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          data-testid="bot-face"
          aria-label={`Change the face of ${row.name}`}
          className="h-10 gap-1 px-1 text-muted-foreground"
        >
          <BotFace face={face} size={32} />
          <ChevronDown aria-hidden className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={`Face of ${row.name}`} className="w-auto p-1.5">
        <RadioGroup
          aria-label="Face"
          value={face}
          orientation="horizontal"
          className="flex gap-1"
          onValueChange={(next) => void pick(next as Face)}
        >
          {CHOICES.map(([choice, label]) => (
            <RadioGroupTile key={choice} value={choice} aria-label={label} data-testid={`bot-face-${choice}`}>
              <BotFace face={choice} size={36} />
            </RadioGroupTile>
          ))}
        </RadioGroup>
      </PopoverContent>
    </Popover>
  );
}
