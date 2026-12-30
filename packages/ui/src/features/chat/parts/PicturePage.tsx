import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { PageSurface } from '../PageSurface';
import { cn } from '@/lib/utils';
import { desktopWidth, tappedSpot, type PictureSpot } from './picture-spot';

/** The row is as tall as the screen, so a tall picture shrinks to fit instead of stretching it. */
const WHOLE = 'grid size-full grid-rows-[minmax(0,1fr)] place-items-center';

interface Props {
  testId: string;
  imageTestId: string;
  src?: string;
  name: string;
  /** Opens at this spot, as large as on a desktop. The whole picture without it. */
  spot?: PictureSpot;
  onDismiss: () => void;
  /** Stands in while there is no picture to show. */
  placeholder: ReactNode;
  children?: ReactNode;
}

/** A picture with the phone's screen to itself: one finger moves it, a tap on the whole of it goes back in. */
export function PicturePage({ testId, imageTestId, src, name, spot, onDismiss, placeholder, children }: Props) {
  return (
    <PageSurface page={{ kind: 'picture', title: name, dismiss: onDismiss }} testId={testId}>
      {src ? (
        <Picture key={src} src={src} name={name} spot={spot} testId={imageTestId} inGallery={Boolean(children)} />
      ) : (
        <div className="grid size-full place-items-center">{placeholder}</div>
      )}
      {children}
    </PageSurface>
  );
}

interface PictureProps {
  src: string;
  name: string;
  spot?: PictureSpot;
  testId: string;
  /** A counter stands at the bottom of the screen. */
  inGallery: boolean;
}

function Picture({ src, name, spot, testId, inGallery }: PictureProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  const [near, setNear] = useState(spot);
  const [fits, setFits] = useState(true);
  const large = near !== undefined && !fits;
  useLayoutEffect(() => {
    const box = frame.current;
    if (!box || !large) return;
    box.scrollTo(near.x * box.scrollWidth - box.clientWidth / 2, near.y * box.scrollHeight - box.clientHeight / 2);
  }, [near, large]);

  const measure = (image: HTMLImageElement) => {
    const full = desktopWidth(image.naturalWidth, image.naturalHeight);
    setWidth(full);
    setFits(full <= image.clientWidth);
  };
  const image = (
    <img
      data-testid={testId}
      src={src}
      alt={name}
      style={large ? { width } : undefined}
      className={large ? 'max-w-none' : 'max-h-full max-w-full object-contain'}
      onLoad={(event) => width === undefined && measure(event.currentTarget)}
    />
  );
  return (
    <>
      <div ref={frame} className="size-full overflow-auto overscroll-contain">
        {large || fits ? (
          <div className={large ? 'grid min-h-full w-max min-w-full place-items-center' : WHOLE}>{image}</div>
        ) : (
          <button
            type="button"
            aria-label={`Show ${name} larger`}
            className={cn(WHOLE, 'focus-visible:focus-line')}
            onClick={(event) => setNear(tappedSpot(event.currentTarget.firstElementChild!, event))}
          >
            {image}
          </button>
        )}
      </div>
      {large && (
        <Button
          variant="outline"
          className={cn(
            'absolute left-1/2 h-11 -translate-x-1/2 rounded-full bg-background px-5 text-base shadow-mf-pop',
            inGallery
              ? 'bottom-[max(3rem,env(safe-area-inset-bottom))]'
              : 'bottom-[max(1rem,env(safe-area-inset-bottom))]',
          )}
          onClick={() => setNear(undefined)}
        >
          Whole picture
        </Button>
      )}
    </>
  );
}
