import { File } from 'expo-file-system';
import type { PasteEventPayload } from 'expo-paste-input';
import type { SelectedImage } from '../Composer';

const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
};

function extensionOf(uri: string): string {
  const ext = uri.split(/[?#]/)[0]!.split('.').pop()?.toLowerCase();
  return ext && MEDIA_TYPES[ext] ? ext : 'png';
}

/** Images from a system Paste in the composer input; text pastes resolve to none (the input inserts them). */
export async function imagesFromPaste(payload: PasteEventPayload): Promise<SelectedImage[]> {
  if (payload.type !== 'images') return [];
  const stamp = Date.now();
  const read = await Promise.all(
    payload.uris.map(async (uri, i): Promise<SelectedImage | null> => {
      try {
        const ext = extensionOf(uri);
        return {
          uri,
          base64: await new File(uri).base64(),
          mediaType: MEDIA_TYPES[ext]!,
          name: `paste-${stamp}-${i}.${ext}`,
        };
      } catch {
        return null;
      }
    }),
  );
  return read.filter((img): img is SelectedImage => img !== null);
}
