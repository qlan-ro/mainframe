import { FILE_REFERENCE_MAX_BYTES, type FileReference } from '@qlan-ro/mainframe-types';

/** A chosen file that cannot be referenced, with the reason the person can act on. */
export class FileReferenceRefused extends Error {
  override name = 'FileReferenceRefused';
}

/** The file's text and bare name; the browser never hands over its folder. */
export async function readFileReference(file: File): Promise<FileReference> {
  const name = file.name.split(/[\\/]/).pop() ?? '';
  if (!name || name === '.' || name === '..' || /\p{Cc}/u.test(name))
    throw new FileReferenceRefused('Choose a file with a plain name.');
  if (file.size > FILE_REFERENCE_MAX_BYTES)
    throw new FileReferenceRefused(`${name} is over 128 KB. Choose a smaller text file.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > FILE_REFERENCE_MAX_BYTES)
    throw new FileReferenceRefused(`${name} is over 128 KB. Choose a smaller text file.`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new FileReferenceRefused(`${name} isn’t UTF-8 text.`);
  }
  if (text.includes('\0')) throw new FileReferenceRefused(`${name} isn’t a text file.`);
  return { name, text };
}
