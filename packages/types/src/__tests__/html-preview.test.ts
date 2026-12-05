import { describe, expect, it } from 'vitest';
import { parseHtmlPreviewRef } from '../html-preview.js';

// The two result texts the adapters' history tests pin
// (mainframe-adapter-claude history_tool_result_tests.rs,
// mainframe-adapter-codex tests/history.rs).
const CLAUDE = '{"previewId":"hp_0123","title":"Chart","bytes":42}';
const CODEX = '[{"text":"{\\"previewId\\":\\"hp_0123\\",\\"title\\":\\"Chart\\",\\"bytes\\":42}","type":"text"}]';

describe('parseHtmlPreviewRef', () => {
  it('reads the reference from a Claude result', () => {
    expect(parseHtmlPreviewRef(CLAUDE)).toEqual({ previewId: 'hp_0123', title: 'Chart', bytes: 42 });
  });

  it('reads the reference from a Codex result', () => {
    expect(parseHtmlPreviewRef(CODEX)).toEqual({ previewId: 'hp_0123', title: 'Chart', bytes: 42 });
  });

  it('accepts a preview without a title', () => {
    expect(parseHtmlPreviewRef('{"previewId":"hp_1","title":null,"bytes":1}')).toEqual({
      previewId: 'hp_1',
      title: null,
      bytes: 1,
    });
  });

  it('counts the title in characters, as the daemon does', () => {
    const ref = (title: string) => JSON.stringify({ previewId: 'hp_1', title, bytes: 1 });
    expect(parseHtmlPreviewRef(ref('😀'.repeat(120)))?.title).toBe('😀'.repeat(120));
    expect(parseHtmlPreviewRef(ref('😀'.repeat(121)))).toBeNull();
  });

  it('rejects errors, prose and malformed references', () => {
    for (const text of [
      'html is 300000 bytes; the limit is 262144',
      'Here is the preview: {"previewId":"hp_1","bytes":1}',
      '{"previewId":"../x","bytes":1}',
      '{"previewId":"hp_1"}',
      '[{"type":"text","text":"not json"}]',
      '',
    ]) {
      expect(parseHtmlPreviewRef(text), text).toBeNull();
    }
  });
});
