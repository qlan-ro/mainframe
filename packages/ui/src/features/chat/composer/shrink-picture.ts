/** Makes a picture that is too large to send smaller, keeping its shape and the words in it readable. */

const LONG_EDGE = 2560;
/** A narrow strip, such as a whole page, would lose its words at that length. */
const SHORT_EDGE = 1000;
/** No provider takes a longer one. */
const LONGEST = 8000;
const JPEG_QUALITY = 0.9;
const TRIES = 8;

export interface OriginalPicture {
  width: number;
  height: number;
  bytes: number;
}

const originals = new WeakMap<File, OriginalPicture>();
/** What a picture was before it was made smaller. */
export const originalOf = (file: File | undefined) => file && originals.get(file);
export function withOriginal(file: File, original: OriginalPicture | undefined): File {
  if (original) originals.set(file, original);
  return file;
}

export function firstScale(width: number, height: number): number {
  const long = Math.max(width, height);
  return Math.min(1, LONGEST / long, Math.max(LONG_EDGE / long, SHORT_EDGE / Math.min(width, height)));
}

export function openPicture(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Couldn’t open the picture'));
    };
    image.src = url;
  });
}

function drawn(image: HTMLImageElement, scale: number, type: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  if (type === 'image/jpeg') {
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY));
}

const EXTENSION: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

function named(name: string, before: string, after: string): string {
  return before === after ? name : `${name.replace(/\.[^.]+$/, '')}.${EXTENSION[after]}`;
}

/** Undefined when no size would do. */
export async function shrinkPicture(image: HTMLImageElement, file: File, limit: number): Promise<File | undefined> {
  const { naturalWidth: width, naturalHeight: height } = image;
  // Words stay sharp in a PNG. A photo is smaller, and no worse, as a JPEG.
  const types = file.type === 'image/jpeg' ? ['image/jpeg'] : ['image/png', 'image/jpeg'];
  let scale = firstScale(width, height);
  for (let attempt = 0; attempt < TRIES; attempt++, scale *= 0.8)
    for (const type of types) {
      const blob = await drawn(image, scale, type);
      if (!blob || blob.size > limit) continue;
      const smaller = new File([blob], named(file.name, file.type, blob.type), { type: blob.type });
      return withOriginal(smaller, { width, height, bytes: file.size });
    }
  return undefined;
}
