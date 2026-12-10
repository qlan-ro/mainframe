/**
 * run-timeline — pure helpers RunView/RunStepRow/RunRepeatGroup share:
 * duration formatting, grouping a Repeat block's flat `<stepId>#<iteration>`
 * fan-out entries (contract §2), the "Kept going" derivation (a timeline
 * entry carries no such flag on the wire — it's `status==='failed'` matched
 * against that step's own `keepGoing` in the definition), and a display
 * label fallback when the frozen step definition isn't found.
 * TDD: test written first, implementation after.
 */
import { describe, expect, it } from 'vitest';
import type { AutomationStep, AutomationTimelineEntry, RepeatBlock } from '../../contract';
import { formatDuration, groupRepeatIterations, isKeptGoing, repeatProgressLabel } from '../run-timeline';

function askAgent(id: string, extra: Partial<AutomationStep> = {}): AutomationStep {
  return { id, kind: 'ask_agent', prompt: [], ...extra } as AutomationStep;
}

function entry(overrides: Partial<AutomationTimelineEntry>): AutomationTimelineEntry {
  return { stepRef: 's1', stepId: 's1', kind: 'ask_agent', status: 'succeeded', ...overrides };
}

describe('formatDuration', () => {
  it('renders whole seconds under a minute', () => {
    expect(formatDuration(0, 12000)).toBe('12s');
    expect(formatDuration(0, 22000)).toBe('22s');
  });

  it('renders minutes and seconds at or above a minute', () => {
    expect(formatDuration(0, 100000)).toBe('1m 40s');
  });

  it('returns null when startedAt or finishedAt is missing (still running/waiting)', () => {
    expect(formatDuration(undefined, 1000)).toBeNull();
    expect(formatDuration(1000, undefined)).toBeNull();
    expect(formatDuration(undefined, undefined)).toBeNull();
  });
});

describe('isKeptGoing', () => {
  it('is false for a succeeded entry even if keepGoing is true', () => {
    const steps = [askAgent('a', { keepGoing: true })];
    expect(isKeptGoing(entry({ stepId: 'a', status: 'succeeded' }), steps)).toBe(false);
  });

  it('is false when the step definition cannot be found', () => {
    expect(isKeptGoing(entry({ stepId: 'missing', status: 'failed' }), [])).toBe(false);
  });
});

describe('groupRepeatIterations', () => {
  const repeatStep: RepeatBlock = {
    id: 'repeat-prs',
    kind: 'repeat',
    items: { stepId: 'list-open-prs', output: 'prs' },
    steps: [askAgent('ask-review-pr')],
  };

  it('returns an empty array when the repeat has not produced any iterations yet', () => {
    expect(groupRepeatIterations([], repeatStep)).toEqual([]);
  });

  it('multiple inner steps in one iteration land in the same group, in timeline order', () => {
    const twoStepRepeat: RepeatBlock = { ...repeatStep, steps: [askAgent('review'), askAgent('comment')] };
    const timeline: AutomationTimelineEntry[] = [
      entry({ stepRef: 'review#1', stepId: 'review' }),
      entry({ stepRef: 'comment#1', stepId: 'comment' }),
    ];
    const groups = groupRepeatIterations(timeline, twoStepRepeat);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.entries.map((e) => e.stepRef)).toEqual(['review#1', 'comment#1']);
  });
});

describe('repeatProgressLabel', () => {
  const repeatStep: RepeatBlock = {
    id: 'repeat-prs',
    kind: 'repeat',
    items: { stepId: 'list-open-prs', output: 'prs' },
    steps: [askAgent('ask-review-pr')],
  };

  it('returns null when no iterations have run yet', () => {
    const repeatEntry = entry({ stepRef: 'repeat-prs', stepId: 'repeat-prs', kind: 'repeat', status: 'running' });
    expect(repeatProgressLabel(repeatEntry, [], repeatStep)).toBeNull();
  });

  it('shows the completed iteration count once the repeat has finished', () => {
    const repeatEntry = entry({ stepRef: 'repeat-prs', stepId: 'repeat-prs', kind: 'repeat', status: 'succeeded' });
    const timeline: AutomationTimelineEntry[] = [
      repeatEntry,
      entry({ stepRef: 'ask-review-pr#1', stepId: 'ask-review-pr', status: 'succeeded' }),
      entry({ stepRef: 'ask-review-pr#2', stepId: 'ask-review-pr', status: 'succeeded' }),
      entry({ stepRef: 'ask-review-pr#3', stepId: 'ask-review-pr', status: 'succeeded' }),
    ];
    expect(repeatProgressLabel(repeatEntry, timeline, repeatStep)).toBe('3 iterations');
  });

  it('singularizes a one-iteration completed count', () => {
    const repeatEntry = entry({ stepRef: 'repeat-prs', stepId: 'repeat-prs', kind: 'repeat', status: 'succeeded' });
    const timeline: AutomationTimelineEntry[] = [
      repeatEntry,
      entry({ stepRef: 'ask-review-pr#1', stepId: 'ask-review-pr', status: 'succeeded' }),
    ];
    expect(repeatProgressLabel(repeatEntry, timeline, repeatStep)).toBe('1 iteration');
  });
});
