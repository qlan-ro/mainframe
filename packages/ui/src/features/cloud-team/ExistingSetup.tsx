import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { fitsBudget } from '../projects/settings/TextBudget';

/** What a private project has already, before the owner shares it. */
export interface ProjectSetup {
  instructions: string;
  /** How many project notes this person keeps. They stay private. */
  notes: number;
  /** Makes the instructions everyone's. Safe to repeat. */
  share: (project: CloudProject, instructions: string) => Promise<void>;
}

export const shareable = ({ instructions }: ProjectSetup) =>
  instructions.length > 0 && fitsBudget(instructions, TURN_CONTEXT_LIMITS.projectInstructions);

interface Props {
  setup: ProjectSetup;
  included: boolean;
  disabled: boolean;
  include: (included: boolean) => void;
}

function explain(fits: boolean, included: boolean) {
  if (!fits)
    return 'They are too long to share, so they stay private. You can share a shorter version later in General.';
  return included
    ? 'Every member can read them, and all bots in this project follow them.'
    : 'They stay private, and bots stop following them. You can share them later in General.';
}

/** Lets the owner see the instructions everyone will follow, and leave them out. */
export function ExistingSetup({ setup, included, disabled, include }: Props) {
  const { instructions, notes } = setup;
  const fits = shareable(setup);
  if (!instructions && !notes) return null;
  return (
    <div className="grid gap-3 rounded-lg border border-border p-3 text-sm" data-testid="cloud-team-setup">
      {instructions && (
        <div className="grid gap-2">
          <Label className="flex items-start gap-2.5 font-normal">
            <Checkbox
              checked={fits && included}
              disabled={disabled || !fits}
              data-testid="cloud-team-share-instructions"
              onCheckedChange={(value) => include(value === true)}
            />
            <span className="grid gap-0.5">
              <span className="font-medium">Share your project instructions</span>
              <span className="text-meta text-muted-foreground">{explain(fits, included)}</span>
            </span>
          </Label>
          <p className="ml-6.5 max-h-32 overflow-auto border-l border-border pl-3 text-meta break-words whitespace-pre-wrap text-muted-foreground">
            {instructions}
          </p>
        </div>
      )}
      {notes > 0 && (
        <p className="text-meta text-muted-foreground" data-testid="cloud-team-private-notes">
          Your {notes === 1 ? 'note' : `${notes} notes`} in Project knowledge {notes === 1 ? 'stays' : 'stay'} private.
          Only your own bots read {notes === 1 ? 'it' : 'them'}.
        </p>
      )}
    </div>
  );
}
