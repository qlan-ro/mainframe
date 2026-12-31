import { FACE_SVG } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { BotFace as Face } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';

interface Props {
  /** Its place stays empty until it is known. */
  face?: Face;
  /** Its width and height in px at the normal text size. */
  size: number;
  className?: string;
}

export const faceUrl = (face: Face) => `data:image/svg+xml,${encodeURIComponent(FACE_SVG[face])}`;

/** A bot, beside its name or in a control that says which bot it is. */
export function BotFace({ face, size, className }: Props) {
  const side = `${size / 16}rem`;
  const style = { width: side, height: side };
  if (!face) return <span aria-hidden style={style} className={cn('block shrink-0', className)} />;
  return (
    <img
      alt=""
      data-face={face}
      draggable={false}
      src={faceUrl(face)}
      style={style}
      className={cn('block shrink-0', className)}
    />
  );
}
