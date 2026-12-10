import { expect, it } from 'vitest';
import { formatReview } from '@/lib/editor/format-line-comment';
import { parseReviewComment } from '@qlan-ro/mainframe-client-core/transcript/view-model/parse-review-comment';

it('reads an editor review back as the comments it was written from', () => {
  const text = formatReview('src/a.ts', [
    { startLine: 5, endLine: 5, lineContent: 'return null;', comment: 'a divider\n\n---\n\nis not a boundary' },
    { startLine: 7, endLine: 7, lineContent: '', comment: 'nothing quoted' },
    { startLine: 12, endLine: 12, lineContent: 'x = ````y````', comment: 'the fence grows' },
    { startLine: 20, endLine: 22, lineContent: 'if (a) {\n  b();\n}', comment: 'extract helper' },
  ]);
  expect(parseReviewComment(text)).toEqual({
    file: 'src/a.ts',
    comments: [
      { start: 5, code: 'return null;', body: 'a divider\n\n---\n\nis not a boundary' },
      { start: 7, code: '', body: 'nothing quoted' },
      { start: 12, code: 'x = ````y````', body: 'the fence grows' },
      { start: 20, end: 22, code: 'if (a) {\n  b();\n}', body: 'extract helper' },
    ],
  });
});
