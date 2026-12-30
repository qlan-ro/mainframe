'use client';

import { Spinner } from '@/components/ui/spinner';
import { useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { DialogContent, DialogTitle } from '@/components/ui/dialog';
import { isTouchTranscript } from '../transcript-density';
import { PicturePage } from './PicturePage';
import type { PictureSpot } from './picture-spot';
import { ImageContextMenu } from './ImageContextMenu';
import { ImageOffIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LightboxSurfaceProps {
  testId: string;
  imageTestId: string;
  src?: string;
  error?: boolean;
  onRetry?: () => void;
  alt?: string;
  /** The file's name, which the phone shows above the picture. */
  name?: string;
  /** Where the picture was tapped, which the phone opens it at. */
  spot?: PictureSpot;
  onDismiss: () => void;
  /** Nav chrome drawn over the image (absolutely positioned by the caller). */
  children?: ReactNode;
}

export function LightboxSurface(props: LightboxSurfaceProps) {
  if (!isTouchTranscript()) return <DesktopLightbox {...props} />;
  const { testId, imageTestId, src, error, onRetry, alt, name, spot, onDismiss, children } = props;
  return (
    <PicturePage
      {...{ testId, imageTestId, src, spot, onDismiss }}
      name={name || alt || 'Picture'}
      placeholder={<NoImage error={error} onRetry={onRetry} />}
    >
      {children}
    </PicturePage>
  );
}

function DesktopLightbox({
  testId,
  imageTestId,
  src,
  error,
  onRetry,
  alt = '',
  onDismiss,
  children,
}: LightboxSurfaceProps) {
  const imageRef = useRef<HTMLImageElement>(null);

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget || event.target === imageRef.current) onDismiss();
  };

  return (
    <DialogContent
      data-testid={testId}
      onClick={handleClick}
      className="max-w-[92vw] rounded-none bg-transparent p-0 shadow-none ring-0 sm:max-w-[92vw]"
    >
      <DialogTitle className="sr-only">Image preview</DialogTitle>
      <ImageContent src={src} imageRef={imageRef} imageTestId={imageTestId} alt={alt} error={error} onRetry={onRetry} />
      {children}
    </DialogContent>
  );
}

function ImageContent({
  src,
  imageRef,
  imageTestId,
  alt,
  error,
  onRetry,
}: {
  src?: string;
  imageRef: RefObject<HTMLImageElement | null>;
  imageTestId: string;
  alt?: string;
  error?: boolean;
  onRetry?: () => void;
}) {
  return src ? (
    <ImageContextMenu src={src}>
      <img
        ref={imageRef}
        data-testid={imageTestId}
        src={src}
        alt={alt}
        className="mx-auto max-h-[88vh] max-w-full rounded-md object-contain"
      />
    </ImageContextMenu>
  ) : (
    <NoImage error={error} onRetry={onRetry} />
  );
}

function NoImage({ error, onRetry }: Pick<LightboxSurfaceProps, 'error' | 'onRetry'>) {
  return (
    <div
      role="status"
      aria-label={error ? 'Image unavailable' : 'Loading image'}
      className="flex min-h-32 flex-col items-center justify-center gap-2 text-muted-foreground"
    >
      {error ? <ImageOffIcon className="size-6" /> : <Spinner aria-hidden role="presentation" className="size-6" />}
      {error && onRetry && (
        <Button variant="outline" size="xs" aria-label="Retry image" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
