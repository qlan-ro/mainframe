/**
 * workflow-labels.test.ts
 *
 * `isWorkflowLabel`/`partitionLabels` take the denylist as a parameter
 * instead of restating it — these tests pin that a caller's set, not a
 * baked-in list, decides what gets withheld (finding #6, todo #286).
 */
import { describe, it, expect } from 'vitest';
import { partitionLabels, withheldLabelsSentence } from '../workflow-labels';

describe('partitionLabels', () => {
  it('withholds nothing for an empty set', () => {
    const result = partitionLabels(['bug', 'route:no-spec'], { prefixes: [], labels: [] });
    expect(result).toEqual({ syncable: ['bug', 'route:no-spec'], withheld: [] });
  });
});

describe('withheldLabelsSentence', () => {
  it('names a single withheld label with singular wording', () => {
    expect(withheldLabelsSentence(['wontfix'])).toBe(
      "1 workflow label stays local — wontfix. Mainframe's pipeline labels are never published and never accepted back from GitHub.",
    );
  });
});
