import { describe, it, expect } from 'vitest';
import { partitionLabels, withheldLabelsSentence } from '../workflow-labels';

describe('workflow labels', () => {
  it('withholds nothing for an empty set, and names a single withheld label in the singular', () => {
    expect(partitionLabels(['bug', 'route:no-spec'], { prefixes: [], labels: [] })).toEqual({
      syncable: ['bug', 'route:no-spec'],
      withheld: [],
    });
    expect(withheldLabelsSentence(['wontfix'])).toBe(
      "1 workflow label stays local — wontfix. Mainframe's pipeline labels are never published and never accepted back from GitHub.",
    );
  });
});
