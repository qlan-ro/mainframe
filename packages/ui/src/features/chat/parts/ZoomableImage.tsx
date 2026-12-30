'use client';

/**
 * Click-to-zoom inline image. Restores the desktop affordance (clicking an
 * in-message image opened a lightbox) that the bare `<img>` port had lost.
 *
 * Single-image zoom only — the native `MessagePartPrimitive.Image` is a bare
 * `<img>` with no zoom, and the inventory decided single-image in-message zoom
 * can go native/shadcn (the multi-image gallery lightbox stays a separate
 * keep-ours). The dialog shell, image, and click-to-dismiss behavior live in
 * `LightboxSurface`.
 */
import { useState, type MouseEvent } from 'react';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { LightboxSurface } from './LightboxSurface';
import { tappedSpot, type PictureSpot } from './picture-spot';

interface ZoomableImageProps {
  src: string;
  alt?: string;
  /** The file's name, for the phone's bar; `alt` without it. */
  name?: string;
  /** Classes for the thumbnail `<img>` (size/shape/border per call site). */
  className?: string;
  /** Forwarded to the thumbnail `<img>` so callers can detect natural dimensions. */
  onLoad?: React.ReactEventHandler<HTMLImageElement>;
  /** Forwarded to the thumbnail `<img>` so callers can fall back when decoding fails. */
  onError?: React.ReactEventHandler<HTMLImageElement>;
}

export function ZoomableImage({ src, alt = '', name, className, onLoad, onError }: ZoomableImageProps) {
  const [open, setOpen] = useState(false);
  const [spot, setSpot] = useState<PictureSpot>();
  const mark = (event: MouseEvent<HTMLButtonElement>) => {
    const picture = event.currentTarget.querySelector('img');
    if (picture) setSpot(tappedSpot(picture, event));
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          data-slot="image-zoom-trigger"
          type="button"
          data-testid="chat-image-zoom-trigger"
          aria-label="View image full size"
          onClick={mark}
          className="block cursor-zoom-in rounded-[inherit] focus-visible:focus-line"
        >
          <img src={src} alt={alt} className={className} onLoad={onLoad} onError={onError} />
        </button>
      </DialogTrigger>
      <LightboxSurface
        testId="chat-image-zoom-dialog"
        imageTestId="chat-image-zoom-image"
        src={src}
        alt={alt}
        name={name}
        spot={spot}
        onDismiss={() => setOpen(false)}
      />
    </Dialog>
  );
}
