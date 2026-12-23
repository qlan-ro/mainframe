/** A private draft the agent saved: opened in the chat's own project on desktop, read-only on the phone. */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { buildChatExtras } from '../../../runtime/chat-extras';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, failed, running, text, tool, user } from './fixtures';

const library = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/artifacts', async (original) => ({ ...(await original<object>()), getArtifactDraft: read }));
vi.mock('@/features/artifact-library/ArtifactLibraryDialog', () => ({
  ArtifactLibraryDialog: (props: { projectId: string; draftId?: string }) => {
    library(props);
    return <div data-testid="library" />;
  },
}));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const RESULT = '{"artifactId":"draft-7","title":"Q4 report","revision":1}';
let roots = 0;
beforeEach(() => {
  roots++;
  library.mockClear();
  useUiPrefs.setState({ finishedWork: 'open' });
});
afterEach(() => {
  delete document.documentElement.dataset.transcriptDensity;
});

function row(over: object = {}) {
  const state = createChatThreadState('chat-fixture');
  const extras = buildChatExtras({} as AcpChatController, 31415, {
    ...state,
    chatConfig: { adapterId: 'claude', projectId: 'proj-a' },
  } as typeof state);
  const part = tool({
    toolCallId: 'capture',
    toolName: 'mcp__mainframe__artifact_create',
    args: { title: 'Q4 report', entrypoint: 'index.html' },
    result: RESULT,
    ...over,
  });
  const messages = [user('Hi'), assistant([part, text('Saved')])];
  return <TurnFixture rootId={`draft-${roots}`} messages={messages} extras={extras} />;
}

it.each([
  ['the row under the reply, with the steps folded', 'fold', 'saved-draft-open-draft-7'],
  ['the step that saved it', 'open', 'artifact-draft-open-capture'],
] as const)('opens the saved draft in the chat’s own project from %s', (_from, finishedWork, testId) => {
  useUiPrefs.setState({ finishedWork });
  render(row());
  expect(screen.queryByTestId('chat-row-capture') === null).toBe(finishedWork === 'fold');
  fireEvent.click(screen.getByTestId(testId));
  expect(screen.getByTestId('library')).toBeInTheDocument();
  expect(library).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'proj-a', draftId: 'draft-7' }));
});

it('opens the draft to read on the phone, and says where to edit it', async () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  const html = '<h1>Q4</h1><script>run()</script>';
  read.mockResolvedValueOnce({
    title: 'Q4 report, renamed',
    entrypoint: 'index.html',
    files: [{ path: 'index.html', contentBase64: btoa(html) }],
  });
  render(row());
  expect(screen.getByText(/Edit or publish it in Mainframe on your computer/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('saved-draft-open-draft-7'));
  expect(await screen.findByRole('dialog', { name: 'Q4 report, renamed' })).toBeInTheDocument();
  expect(read).toHaveBeenCalledWith('proj-a', 'draft-7');
  expect(screen.getByTitle('Preview of index.html').getAttribute('srcdoc')).toContain('<h1>Q4</h1>');
  expect(screen.getByTestId('draft-reader-still')).toBeInTheDocument();
  expect(library).not.toHaveBeenCalled();
});

it('says so when the phone can’t load the draft', async () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  read.mockRejectedValueOnce(new Error('gone'));
  render(row());
  fireEvent.click(screen.getByTestId('saved-draft-open-draft-7'));
  expect(await screen.findByRole('alert')).toHaveTextContent('This draft couldn’t be loaded.');
});

it.each([
  ['is in flight', running],
  ['failed', { ...failed, result: 'Path outside project' }],
  ['returned no draft', { result: 'Saved {"artifactId":"draft-7"}' }],
])('offers no draft to open for a call that %s', (_what, over) => {
  render(row(over));
  expect(screen.queryByRole('button', { name: /^Open / })).toBeNull();
});
