/** A UI change as two pictures side by side, with the ways to its pull request and its session. */
import { useState } from 'react';
import { GitPullRequest, ImageOff, SquareArrowOutUpRight } from 'lucide-react';
import type { ShownChange } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useOpenLink } from '../links/use-open-link';
import { useOpenChild } from '../orchestration/use-delegated-task';
import { ImageLightbox } from '../parts/ImageLightbox';
import { isTouchTranscript } from '../transcript-density';
import { useKeptPictures, type KeptPicture } from './use-kept-pictures';

const FRAME = 'w-full rounded-[8px] border border-border';

function Picture({ picture, label, onOpen }: { picture: KeptPicture; label: string; onOpen: () => void }) {
  const { src, error, onRetry } = picture;
  if (src)
    return (
      <button
        type="button"
        data-testid={`shown-picture-${label.toLowerCase()}`}
        aria-label={`View the ${label.toLowerCase()} picture full size`}
        onClick={onOpen}
        className="block cursor-zoom-in rounded-[8px] focus-visible:focus-line"
      >
        <img src={src} alt={label} className={cn(FRAME, 'max-h-120 object-cover object-top')} />
      </button>
    );
  return (
    <div
      role="status"
      className={cn(FRAME, 'flex aspect-[8/5] flex-col items-center justify-center gap-2 text-muted-foreground')}
    >
      {error ? (
        <>
          <ImageOff aria-hidden className="size-5" />
          <span className="text-meta">Couldn’t load the picture</span>
          <Button
            variant="outline"
            size="xs"
            data-testid={`shown-picture-retry-${label.toLowerCase()}`}
            onClick={onRetry}
          >
            Retry
          </Button>
        </>
      ) : (
        <Spinner aria-label="Loading the picture" className="size-5" />
      )}
    </div>
  );
}

function NextSteps({ change: { prUrl, chatId }, id }: { change: ShownChange; id: string }) {
  const { open } = useOpenLink();
  const { openChild } = useOpenChild(chatId ? { childChatId: chatId, title: undefined } : null, 'session');
  if (!prUrl && !openChild) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {prUrl && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              data-testid={`shown-result-pr-${id}`}
              aria-label={`Open PR on ${new URL(prUrl).host}`}
              onClick={() => open(prUrl)}
            >
              <GitPullRequest className="text-muted-foreground" />
              Open PR
            </Button>
          </TooltipTrigger>
          <TooltipContent className="wrap-anywhere">{prUrl}</TooltipContent>
        </Tooltip>
      )}
      {openChild && (
        <Button variant="outline" data-testid={`shown-result-session-${id}`} onClick={openChild}>
          <SquareArrowOutUpRight className="text-muted-foreground" />
          Open session
        </Button>
      )}
    </div>
  );
}

export function ChangeResult({ change, id }: { change: ShownChange; id: string }) {
  const pictures = useKeptPictures(change.pictures);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <div className={cn('grid gap-2', isTouchTranscript() ? 'gap-3' : 'grid-cols-2')}>
        {pictures.map(({ label, ...picture }, index) => (
          <figure key={label} className="flex min-w-0 flex-col gap-1">
            <figcaption className="text-meta text-muted-foreground">{label}</figcaption>
            <Picture picture={picture} label={label} onOpen={() => setOpen(index)} />
          </figure>
        ))}
      </div>
      <NextSteps change={change} id={id} />
      <ImageLightbox
        images={pictures.map((picture) => ({ ...picture, alt: picture.label }))}
        index={open}
        onIndexChange={setOpen}
      />
    </div>
  );
}
