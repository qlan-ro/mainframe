/** A point of a picture, as fractions of its width and height. */
export interface PictureSpot {
  x: number;
  y: number;
}

const CENTRE: PictureSpot = { x: 0.5, y: 0.5 };
/** A screenshot this wide was taken on a display with two pixels to the point. */
const RETINA_WIDTH = 1800;

const within = (part: number, whole: number) => Math.min(1, Math.max(0, part / whole));

/** Where a tap landed. A press from a keyboard or a screen reader has no place, so it means the middle. */
export function tappedSpot(picture: Element, { clientX, clientY }: { clientX: number; clientY: number }): PictureSpot {
  const { left, top, width, height } = picture.getBoundingClientRect();
  if (!width || !height || (clientX === 0 && clientY === 0)) return CENTRE;
  return { x: within(clientX - left, width), y: within(clientY - top, height) };
}

/** The width a picture has on a desktop display, in CSS pixels. */
export function desktopWidth(naturalWidth: number): number {
  return naturalWidth > RETINA_WIDTH ? naturalWidth / 2 : naturalWidth;
}
