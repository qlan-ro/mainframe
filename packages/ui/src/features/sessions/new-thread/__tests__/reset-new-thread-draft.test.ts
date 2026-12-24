/** assistant-ui reuses one `__LOCALID_*` slot until a message is sent, so an abandoned draft must not leak into the next New. */
import { beforeEach, expect, it, vi } from 'vitest';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { chosenFileFor, useFileReferences } from '@/features/chat/file-reference/file-reference-store';
import { useLayoutStore } from '@/store/layout';
import { getDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { isDraftDiscarded, markDraftDiscarded } from '../discarded-drafts';
import { rescopeNewThreadDraft, resetNewThreadDraft } from '../reset-new-thread-draft';

const abandonCreateForLocal = vi.hoisted(() => vi.fn());
vi.mock('../../runtime/new-thread-coordinator', () => ({ abandonCreateForLocal }));

const ID = '__LOCALID_1';
const OTHER = '__LOCALID_2';

beforeEach(() => {
  abandonCreateForLocal.mockReset();
  for (const id of [ID, OTHER]) fill(id);
  useLayoutStore.getState().setActiveSession('chat-42');
});

function fill(id: string): void {
  resetNewThreadDraft(id);
  abandonCreateForLocal.mockReset();
  setDraftConfig(id, { projectId: 'proj-A', adapterId: 'claude' });
  useNewThreadReady.getState().markReady(id);
  markDraftDiscarded(id);
  useLayoutStore.getState().setActiveSession(id);
  useLayoutStore.getState().toggleSurface('workspace');
  useComposerSegments.getState().append(id, { quote: 'first', liveText: '' });
  useComposerSegments.getState().append(id, { quote: 'second', liveText: 'about the first' });
  useSessionReferences.getState().record(id, 'Quota', '/x/quota.jsonl');
  const reference = { name: 'brief.md', text: 'the brief' };
  useFileReferences.getState().choose(id, { reference, workerId: 'studio' });
  useDraftContent
    .getState()
    .add(id, [{ kind: 'capture', type: 'screenshot', imageDataUrl: 'data:image/png;base64,AA', note: 'too wide' }]);
}

const setupOf = (id: string) => ({
  project: getDraftConfig(id)?.projectId,
  ready: useNewThreadReady.getState().isReady(id),
  discarded: isDraftDiscarded(id),
  laidOut: useLayoutStore.getState().sessions.has(id),
});
const writtenIn = (id: string) => ({
  quotes: useComposerSegments.getState().byThread[id]?.committed.map(({ quote, text }) => [quote, text]),
  liveQuote: useComposerSegments.getState().byThread[id]?.liveQuote?.text,
  references: useSessionReferences.getState().byThread[id],
  notes: draftItemsOf(id).map(({ note }) => note),
  file: chosenFileFor(id)?.reference.name,
});

const SETUP = { project: 'proj-A', ready: true, discarded: true, laidOut: true };
const WRITTEN = {
  quotes: [['first', 'about the first']],
  liveQuote: 'second',
  references: { Quota: '/x/quota.jsonl' },
  notes: ['too wide'],
  file: 'brief.md',
};

it.each([
  [
    'goes when another new session starts, but for the chosen file',
    resetNewThreadDraft,
    { quotes: [], references: {}, notes: [], file: 'brief.md' },
  ],
  ['stays when the draft moves to another project', rescopeNewThreadDraft, WRITTEN],
])('the setup goes, and what was written %s', (_what, reset, written) => {
  reset(ID);
  expect(setupOf(ID)).toEqual({ ready: false, discarded: false, laidOut: false });
  expect(writtenIn(ID)).toEqual(written);
  expect(abandonCreateForLocal).toHaveBeenCalledExactlyOnceWith(ID);
  expect({ ...setupOf(OTHER), ...writtenIn(OTHER) }).toEqual({ ...SETUP, ...WRITTEN });
});

it('re-seeds a chat-only arrangement in place when the reused slot is on screen', () => {
  useLayoutStore.getState().setActiveSession(ID);
  expect(useLayoutStore.getState().layout.top).toContain('workspace');
  resetNewThreadDraft(ID);
  expect(useLayoutStore.getState().layout.top).toEqual(['chat']);
});

it('does nothing for an empty slot', () => {
  for (const reset of [resetNewThreadDraft, rescopeNewThreadDraft]) for (const id of [null, undefined]) reset(id);
  expect(abandonCreateForLocal).not.toHaveBeenCalled();
});
