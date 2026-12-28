import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect } from 'react';
import { Volume2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stopReading, useReadAloud } from './read-aloud';

const isRead = (place: string) => useReadAloud.getState().reading?.place === place;

/** While a reply of this chat is read aloud, wherever its transcript is scrolled to. */
export function ReadingBar({ place }: { place: string }) {
  const reading = useReadAloud((s) => s.reading?.place === place);
  useEffect(
    () => () => {
      if (isRead(place)) stopReading();
    },
    [place],
  );
  if (!reading) return null;
  return (
    <div
      data-testid="reading-bar"
      className="mb-2 flex items-center gap-2 rounded-lg bg-muted/60 py-1.5 pr-1.5 pl-2.5 text-sm text-foreground"
    >
      <Volume2Icon aria-hidden className="size-4 shrink-0 text-live" />
      <FadeLabel role="status" className="flex-1">
        Reading the reply aloud
      </FadeLabel>
      <Button size="xs" variant="outline" data-testid="reading-stop" onClick={stopReading}>
        Stop
      </Button>
    </div>
  );
}
