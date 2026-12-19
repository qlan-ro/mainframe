/** A private draft the agent saved: opened in the chat's own project on desktop, described in words on the phone. */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { buildChatExtras } from '../../../runtime/chat-extras';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, failed, running, text, tool, user } from './fixtures';

const library = vi.hoisted(() => vi.fn());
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

it('opens the saved draft in the chat’s own project', () => {
  render(row());
  expect(screen.getByText('private · revision 1', { exact: false })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open the draft' }));
  expect(screen.getByTestId('library')).toBeInTheDocument();
  expect(library).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'proj-a', draftId: 'draft-7' }));
});

it('tells the phone where the draft lives instead of offering to open it', () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  render(row());
  expect(screen.queryByRole('button', { name: 'Open the draft' })).toBeNull();
  expect(screen.getByText(/Open it in Mainframe on your computer/)).toBeInTheDocument();
});

it.each([
  ['is in flight', running],
  ['failed', { ...failed, result: 'Path outside project' }],
  ['returned no draft', { result: 'Saved {"artifactId":"draft-7"}' }],
])('offers no draft to open for a call that %s', (_what, over) => {
  render(row(over));
  expect(screen.queryByRole('button', { name: 'Open the draft' })).toBeNull();
});
