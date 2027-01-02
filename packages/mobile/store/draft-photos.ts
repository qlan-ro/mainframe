/** The photos of unsent messages as files in the app's storage, so they outlive the app. */
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import type { SelectedImage } from '../components/chat/Composer';

/** A photo as it is stored: `file` is a name, since the app's folder moves with an update. */
export type StoredPhoto = Pick<SelectedImage, 'name' | 'mediaType'> & { file: string };

const files = new WeakMap<SelectedImage, StoredPhoto>();
const folder = () => new Directory(Paths.document, 'draft-photos');

/** Writes the photo the first time it is stored. One that can't be written is said to be lost after a restart. */
export function storedPhoto(image: SelectedImage): StoredPhoto {
  const known = files.get(image);
  if (known) return known;
  const kind = image.mediaType.match(/\w+$/)?.[0] ?? 'image';
  const stored = { name: image.name, mediaType: image.mediaType, file: `${Crypto.randomUUID()}.${kind}` };
  files.set(image, stored);
  try {
    folder().create({ intermediates: true, idempotent: true });
    new File(folder(), stored.file).writeSync(image.base64, { encoding: 'base64' });
  } catch (error) {
    console.warn('[drafts] a photo was not kept', error);
  }
  return stored;
}

export function readPhoto(stored: StoredPhoto): SelectedImage | undefined {
  try {
    const file = new File(folder(), stored.file);
    const image = { uri: file.uri, base64: file.base64Sync(), mediaType: stored.mediaType, name: stored.name };
    files.set(image, stored);
    return image;
  } catch (error) {
    console.warn('[drafts] a photo is gone', error);
    return undefined;
  }
}

export function dropPhoto(image: SelectedImage) {
  const stored = files.get(image);
  if (!stored) return;
  files.delete(image);
  try {
    new File(folder(), stored.file).delete();
  } catch (error) {
    console.warn('[drafts] a photo was not removed', error);
  }
}

/** Removes what an earlier run of the app left behind. */
export function keepOnlyPhotos(images: readonly SelectedImage[]) {
  const kept = new Set(images.map((image) => files.get(image)?.file));
  try {
    if (!folder().exists) return;
    for (const entry of folder().list()) if (!kept.has(entry.name)) entry.delete();
  } catch (error) {
    console.warn('[drafts] old photos were not removed', error);
  }
}
