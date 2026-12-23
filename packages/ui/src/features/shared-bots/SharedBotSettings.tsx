import type { ReactNode } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useFocusBack } from '../projects/settings/use-focus-back';
import { audienceText, personName, type Audience } from './audience';

interface Props {
  bot: SharedBot;
  runsWith: string;
  audience: Audience;
  /** The reader's membership. */
  mine: string;
  close: () => void;
  open: () => void;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** What a member sees of a shared bot. */
export function SharedBotSettings({ bot, runsWith, audience, mine, close, open }: Props) {
  const focusBack = useFocusBack();
  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent
        onCloseAutoFocus={focusBack}
        className="max-h-[90vh] overflow-y-auto"
        data-testid={`shared-bot-settings-${bot.id}`}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{bot.name}</DialogTitle>
          <DialogDescription>Only the project owner can change this bot.</DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border border-y border-border text-sm">
          <Fact label="Provider">{runsWith}</Fact>
          <Fact label="Runs on">{bot.workerName}</Fact>
          <Fact label="Created by">{personName(audience, bot.createdBy, mine)}</Fact>
          <Fact label="Template">Version {bot.templateRevision}</Fact>
          <Fact label="Who can use it">
            {audienceText(audience, bot)}. They can all read every conversation with it, and so can people added later.
          </Fact>
        </dl>
        <DialogFooter>
          <Button variant="outline" data-testid="shared-bot-settings-close" onClick={close}>
            Close
          </Button>
          <Button data-testid={`shared-bot-settings-open-${bot.id}`} onClick={open}>
            Open chat
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
