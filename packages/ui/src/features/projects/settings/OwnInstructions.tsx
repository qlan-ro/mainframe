import { useState } from 'react';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { shareInstructions, type ProjectAccess } from '../../cloud/project-knowledge';
import { Failure } from './Failure';
import { fitsBudget } from './TextBudget';

/** Instructions from before the project was shared. They apply to this person's bots until the team has some. */
export function OwnInstructions({ access, text }: { access: ProjectAccess; text: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fits = fitsBudget(text, TURN_CONTEXT_LIMITS.projectInstructions);
  async function share() {
    setBusy(true);
    setError('');
    try {
      await shareInstructions(access, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t share the instructions.');
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 grid gap-2" data-testid="project-instructions-own">
      <p className="text-sm font-medium">Only you</p>
      <p className="text-xs text-muted-foreground">
        Your instructions from before this project was shared. Your own bots follow them until the team has
        instructions.
      </p>
      <p className="max-h-40 overflow-auto border-l border-border pl-3 text-sm break-words whitespace-pre-wrap text-muted-foreground">
        {text}
      </p>
      <Failure>{error}</Failure>
      {access.project.role === 'owner' &&
        (fits ? (
          <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            disabled={busy}
            data-testid="project-instructions-share-own"
            onClick={() => void share()}
          >
            Share with everyone
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">They are too long to share as they are.</p>
        ))}
    </div>
  );
}
