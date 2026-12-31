import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { BackArrow } from './BackArrow';
import type { BotRow } from './bot-rows';
import { FacePicker } from './FacePicker';
import { navigate } from './use-bot-navigation';

export function BotHeading({
  row,
  back,
  open,
  changed,
  children,
  showGeneral,
}: {
  row: BotRow;
  back: () => void;
  open: () => void;
  changed: () => Promise<unknown>;
  children: ReactNode;
  /** A project's own bot leads to the instructions it follows. */
  showGeneral?: () => void;
}) {
  return (
    <div className="group/row grid gap-2">
      <div className="flex items-center gap-2">
        <BackArrow to="Bots" testId="bots-back" className="-mr-1" onClick={() => navigate(back)} />
        <FacePicker row={row} changed={changed} />
        <h2 className="min-w-0 flex-1 text-lg font-semibold">
          <FadeLabel>{row.name}</FadeLabel>
        </h2>
        {children}
        <Button
          variant="outline"
          data-testid="bot-open-chat"
          disabledReason={row.blocked ?? (row.state === 'missing' ? 'This bot no longer exists' : undefined)}
          onClick={() => navigate(open)}
        >
          Open chat
        </Button>
      </div>
      {showGeneral && (
        <p className="text-xs text-muted-foreground">
          Follows the{' '}
          <Button variant="link" className="h-auto p-0 text-xs" data-testid="show-instructions" onClick={showGeneral}>
            project instructions
          </Button>
        </p>
      )}
      {row.blocked && <p className="text-meta text-muted-foreground">{row.blocked}</p>}
    </div>
  );
}
