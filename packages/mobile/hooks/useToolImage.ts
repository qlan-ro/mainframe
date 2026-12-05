import { useCallback, useEffect, useState } from 'react';
import type { ToolResultImage } from '@qlan-ro/mainframe-types';
import { loadToolImage, peekToolImage } from '../lib/tool-images';

export type ToolImageStatus = 'loading' | 'ready' | 'error';

export interface ToolImageView {
  status: ToolImageStatus;
  /** A `data:` URI of the original pixels once ready. */
  src?: string;
  /** Fetches a failed reference again. */
  retry: () => void;
}

export const toolImageSrc = (image: { mediaType: string; data: string }): string =>
  `data:${image.mediaType};base64,${image.data}`;

interface Resolution {
  uri: string;
  attempt: number;
  image?: ToolResultImage;
  failed?: boolean;
}

/**
 * The pixels of one tool-result image. Inline pixels are ready at once; a
 * reference (empty `data` plus a daemon-relative `uri`) is fetched through the
 * shared cache, so a remounted row or a gallery opening on the same image does
 * not fetch again. A failure waits for `retry`.
 */
export function useToolImage(image: ToolResultImage): ToolImageView {
  const { mediaType, data, uri } = image;
  const reference = !data && uri ? uri : undefined;
  const [attempt, setAttempt] = useState(0);
  const [resolution, setResolution] = useState<Resolution | undefined>();

  useEffect(() => {
    if (!reference) return;
    let current = true;
    const settle = (next: Partial<Resolution>) => {
      if (current) setResolution({ uri: reference, attempt, ...next });
    };
    loadToolImage(reference).then(
      (loaded) => settle({ image: loaded }),
      () => settle({ failed: true }),
    );
    return () => {
      current = false;
    };
  }, [reference, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  if (!reference)
    return data ? { status: 'ready', src: toolImageSrc({ mediaType, data }), retry } : { status: 'error', retry };
  const cached = peekToolImage(reference);
  if (cached) return { status: 'ready', src: toolImageSrc(cached), retry };
  const settled = resolution?.uri === reference && resolution.attempt === attempt ? resolution : undefined;
  if (settled?.image) return { status: 'ready', src: toolImageSrc(settled.image), retry };
  if (settled?.failed) return { status: 'error', retry };
  return { status: 'loading', retry };
}
