/**
 * save-issues — turns a rejected save into the same `ValidationIssue[]` the
 * client-side `validate()` produces, so a daemon rejection lands on the step
 * that caused it instead of only in a toast.
 *
 * Only a rejection that carries per-item `errors[]` is a verdict on the draft.
 * A detail-less failure (network, 500) says nothing about the steps, so it
 * stays a toast: turning it into an issue would gate Save on a draft the
 * daemon never judged, and the user would have to edit something arbitrary to
 * get a retry.
 */
import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { saveIssuesFrom } from '../save-issues';

describe('saveIssuesFrom', () => {
  it('keeps an automation-level detail unpinned so the footer shows it', () => {
    const err = new ApiRequestError('nope', [{ stepId: null, message: 'Give your automation a name.' }]);

    expect(saveIssuesFrom(err)).toEqual([{ stepId: null, level: 'error', msg: 'Give your automation a name.' }]);
  });

  it('reports nothing for a rejection with no per-item errors — the toast owns it', () => {
    expect(saveIssuesFrom(new ApiRequestError('Automation is not valid'))).toEqual([]);
  });

  it('reports nothing for a non-Error rejection', () => {
    expect(saveIssuesFrom('boom')).toEqual([]);
  });
});
