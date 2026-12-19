import { describe, expect, it } from 'vitest';
import { FILE_REFERENCE_MAX_BYTES } from '@qlan-ro/mainframe-types';
import { FileReferenceRefused, readFileReference } from '../read-file-reference';

const file = (bytes: BlobPart, name = 'brief.md') => new File([bytes], name);

describe('readFileReference', () => {
  it('reads one UTF-8 text file up to 128 KB under its bare name', async () => {
    await expect(readFileReference(file('Lauch on 20 January.'))).resolves.toEqual({
      name: 'brief.md',
      text: 'Lauch on 20 January.',
    });
    const full = await readFileReference(file('é'.repeat(FILE_REFERENCE_MAX_BYTES / 2)));
    expect(full.text).toHaveLength(FILE_REFERENCE_MAX_BYTES / 2);
  });

  it.each([
    ['over the limit', file('x'.repeat(FILE_REFERENCE_MAX_BYTES + 1)), 'over 128 KB'],
    ['not UTF-8', file(new Uint8Array([0xff, 0xfe, 0x41])), 'isn’t UTF-8 text'],
    ['binary', file(new Uint8Array([0x41, 0x00, 0x42])), 'isn’t a text file'],
    ['without a plain name', file('hi', 'a\nb.md'), 'plain name'],
  ])('refuses a file %s', async (_case, chosen, says) => {
    const read = readFileReference(chosen);
    await expect(read).rejects.toBeInstanceOf(FileReferenceRefused);
    await expect(read).rejects.toThrow(says);
  });
});
