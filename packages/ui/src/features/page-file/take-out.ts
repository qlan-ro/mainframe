import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';

/** Leaves room for the number and the ending within a file system's 255 bytes. */
const LONGEST_NAME_BYTES = 200;
const MOST_COPIES = 100;

/** `title` as a name every file system takes. */
export function fileNameFor(title: string): string {
  const allowed = title.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-').replace(/^[.\s]+|[.\s]+$/g, '');
  const encoder = new TextEncoder();
  let name = '';
  let bytes = 0;
  for (const character of allowed) {
    bytes += encoder.encode(character).length;
    if (bytes > LONGEST_NAME_BYTES) break;
    name += character;
  }
  return name.trim() || 'Page';
}

async function saveAsNew(name: string, ending: string, content: string): Promise<string> {
  for (let copy = 1; ; copy++) {
    const file = `${name}${copy > 1 ? ` ${copy}` : ''}${ending}`;
    try {
      await getHost().fs.saveDownload(file, content);
      return file;
    } catch (error) {
      // The app never replaces a file, and tells it only in words.
      if (copy === MOST_COPIES || !/exists/i.test(String(error))) throw error;
    }
  }
}

export interface PageFile {
  title: string;
  /** With its dot: ".html". */
  ending: string;
  content: () => string | Promise<string>;
}

export async function saveToDownloads({ title, ending, content }: PageFile): Promise<void> {
  try {
    const file = await saveAsNew(fileNameFor(title), ending, await content());
    mfToast.success('Saved to your Downloads folder', { description: file });
  } catch (error) {
    mfToast.error('Couldn’t save the file', { description: error instanceof Error ? error.message : String(error) });
  }
}

export async function copyAsFile({ title, ending, content }: PageFile): Promise<void> {
  const file = `${fileNameFor(title)}${ending}`;
  try {
    await getHost().fs.copyFile(file, await content());
    mfToast.success('Copied the file', { description: file });
  } catch (error) {
    mfToast.error('Couldn’t copy the file', { description: error instanceof Error ? error.message : String(error) });
  }
}
