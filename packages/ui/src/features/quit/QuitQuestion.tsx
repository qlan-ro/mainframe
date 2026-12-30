import { useRef, useState } from 'react';
import type { QuitWork } from '@qlan-ro/mainframe-types';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { FadeLabel } from '@/components/ui/fade-label';
import { formatClock } from '@/lib/format-clock';
import { useHost } from '@/lib/host';
import { useArrival } from '@/lib/host/use-arrival';
import { mfToast } from '@/lib/toast';

const LISTED = 5;

function wordsOf({ sessions, automation }: QuitWork): { title: string; text: string } {
  const n = sessions.length;
  const at = automation && formatClock(automation.at);
  if (n === 0)
    return {
      title: `“${automation?.name}” runs at ${at}`,
      text: 'If you quit, it doesn’t run. If you only close the window, it runs while this Mac is awake.',
    };
  const missed = automation ? `, and “${automation.name}” doesn’t run at ${at}` : '';
  return {
    title: n === 1 ? '1 session is still working' : `${n} sessions are still working`,
    text: `If you quit, ${n === 1 ? 'it stops' : 'they stop'} in the middle of a step${missed}. If you only close the window, everything goes on while this Mac is awake.`,
  };
}

function Sessions({ sessions }: Pick<QuitWork, 'sessions'>) {
  if (sessions.length === 0) return null;
  const more = sessions.length - LISTED;
  return (
    <ul className="divide-y divide-border text-body">
      {sessions.slice(0, LISTED).map(({ title, project }, i) => (
        <li key={i} className="flex h-9 items-center gap-4">
          <FadeLabel className="min-w-0 flex-1">{title}</FadeLabel>
          {project && <FadeLabel className="max-w-[40%] text-meta text-muted-foreground">{project}</FadeLabel>}
        </li>
      ))}
      {more > 0 && <li className="flex h-9 items-center text-muted-foreground">and {more} more</li>}
    </ul>
  );
}

/** ⌘Q while something works here. The shell quits by itself when there is nothing to ask. */
export function QuitQuestion() {
  const { quit } = useHost();
  const [work, setWork] = useState<QuitWork | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  useArrival('quit', setWork);
  if (!work) return null;
  const { title, text } = wordsOf(work);
  const answer = (act: () => Promise<void>) => () =>
    void act().catch((error: unknown) =>
      mfToast.error('Couldn’t do that', { description: error instanceof Error ? error.message : String(error) }),
    );
  return (
    <AlertDialog open onOpenChange={(open) => !open && setWork(null)}>
      <AlertDialogContent
        data-testid="quit-question"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          close.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <Sessions sessions={work.sessions} />
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="quit-cancel">Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" data-testid="quit-now" onClick={answer(quit.now)}>
            Quit now
          </AlertDialogAction>
          <AlertDialogAction ref={close} data-testid="quit-close-window" onClick={answer(quit.closeWindow)}>
            Close window
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
