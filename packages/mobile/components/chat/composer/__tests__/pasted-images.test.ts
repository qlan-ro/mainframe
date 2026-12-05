import { describe, it, expect, vi } from 'vitest';

const BASE64_BY_URI: Record<string, string> = {
  'file:///tmp/a.png': 'BASE64_A',
  'file:///tmp/b.jpg': 'BASE64_B',
  'file:///tmp/c.jpeg?x=1': 'BASE64_C',
  'file:///tmp/d.unknownext': 'BASE64_D',
  'file:///tmp/ok1.png': 'BASE64_OK1',
  'file:///tmp/broken.png': 'BASE64_BROKEN',
  'file:///tmp/ok2.png': 'BASE64_OK2',
};

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(public uri: string) {}
    async base64() {
      if (this.uri === 'file:///tmp/broken.png') throw new Error('read failed');
      const value = BASE64_BY_URI[this.uri];
      if (value === undefined) throw new Error(`no fixture for ${this.uri}`);
      return value;
    }
  },
}));

import { imagesFromPaste } from '../pasted-images';

describe('imagesFromPaste', () => {
  it('returns no images for a text payload', async () => {
    const result = await imagesFromPaste({ type: 'text', value: 'hello' } as never);
    expect(result).toEqual([]);
  });

  it('returns no images for an unsupported payload', async () => {
    const result = await imagesFromPaste({ type: 'unsupported' } as never);
    expect(result).toEqual([]);
  });

  it('reads a png and a jpg into SelectedImage entries with matching media types', async () => {
    const result = await imagesFromPaste({
      type: 'images',
      uris: ['file:///tmp/a.png', 'file:///tmp/b.jpg'],
    } as never);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ uri: 'file:///tmp/a.png', base64: 'BASE64_A', mediaType: 'image/png' });
    expect(result[0]!.name).toMatch(/^paste-\d+-0\.png$/);
    expect(result[1]).toMatchObject({ uri: 'file:///tmp/b.jpg', base64: 'BASE64_B', mediaType: 'image/jpeg' });
    expect(result[1]!.name).toMatch(/^paste-\d+-1\.jpg$/);
  });

  it('strips a query string and lowercases the extension', async () => {
    const result = await imagesFromPaste({
      type: 'images',
      uris: ['file:///tmp/c.jpeg?x=1'],
    } as never);

    expect(result).toEqual([
      {
        uri: 'file:///tmp/c.jpeg?x=1',
        base64: 'BASE64_C',
        mediaType: 'image/jpeg',
        name: expect.stringMatching(/^paste-\d+-0\.jpeg$/),
      },
    ]);
  });

  it('falls back to png for an unrecognized extension', async () => {
    const result = await imagesFromPaste({
      type: 'images',
      uris: ['file:///tmp/d.unknownext'],
    } as never);

    expect(result[0]!.mediaType).toBe('image/png');
    expect(result[0]!.name).toMatch(/\.png$/);
  });

  it('skips a uri whose read throws, keeping the others in order', async () => {
    const result = await imagesFromPaste({
      type: 'images',
      uris: ['file:///tmp/ok1.png', 'file:///tmp/broken.png', 'file:///tmp/ok2.png'],
    } as never);

    expect(result).toHaveLength(2);
    expect(result[0]!.uri).toBe('file:///tmp/ok1.png');
    expect(result[0]!.base64).toBe('BASE64_OK1');
    expect(result[1]!.uri).toBe('file:///tmp/ok2.png');
    expect(result[1]!.base64).toBe('BASE64_OK2');
  });
});
