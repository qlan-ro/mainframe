import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { closeSharedBot, useOpenBot } from './api';
import { OpenedBot } from './OpenedBot';

/** Shows the open shared bot over the app, until the main column mounts `SharedBotMain` in its place. */
export function SharedBotHost() {
  const open = useOpenBot((s) => s.open);
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(next) => !next && closeSharedBot()}>
      <DialogContent showCloseButton={false} className="flex h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogTitle className="sr-only">Shared bot</DialogTitle>
        <DialogDescription className="sr-only">A conversation with a bot this project shares.</DialogDescription>
        <OpenedBot open={open} />
      </DialogContent>
    </Dialog>
  );
}
