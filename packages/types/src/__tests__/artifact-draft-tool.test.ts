import { describe, expect, it } from 'vitest';
import { parseArtifactCreateResult } from '../artifact-draft-tool.js';

const DRAFT = { artifactId: 'V1StGXR8_Z5jdHi6B-myT', title: 'Report', revision: 1 };

describe('parseArtifactCreateResult', () => {
  it.each([
    ['Claude', JSON.stringify(DRAFT)],
    ['Codex', JSON.stringify([{ type: 'text', text: JSON.stringify(DRAFT) }])],
  ])('reads the draft from a %s result', (_name, text) => {
    expect(parseArtifactCreateResult(text)).toEqual(DRAFT);
  });

  it('rejects errors, prose and malformed drafts', () => {
    for (const text of [
      'Path outside project',
      `Saved: ${JSON.stringify(DRAFT)}`,
      JSON.stringify({ ...DRAFT, artifactId: '../x' }),
      JSON.stringify({ ...DRAFT, revision: 0 }),
      JSON.stringify({ artifactId: 'a', title: 'R' }),
      '',
    ]) {
      expect(parseArtifactCreateResult(text), text).toBeNull();
    }
  });
});
