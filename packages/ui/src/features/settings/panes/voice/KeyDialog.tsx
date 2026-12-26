import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { VoiceKeyStep } from '@/features/voice/VoiceKeyStep';
import { workerInSentence } from '@/lib/daemon/local-target';

interface Props {
  worker: WorkerChoice;
  saved: () => void;
  close: () => void;
}

/** Gives one worker a key, in place of any it has. A key can't be read back. */
export function KeyDialog({ worker, saved, close }: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent showCloseButton={false} data-testid="voice-key-dialog" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Voice key for {workerInSentence(worker.label)}</DialogTitle>
          <DialogDescription>It is only used for voice, and Mainframe never shows it again.</DialogDescription>
        </DialogHeader>
        <VoiceKeyStep
          worker={worker}
          onSaved={() => {
            saved();
            close();
          }}
        />
        <DialogFooter>
          <Button type="button" variant="outline" data-testid="voice-key-close" onClick={close}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
