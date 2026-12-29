import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bg, facade, settle, world } from '@/features/workspace-chat/__tests__/subagent-tab-body-fixture';
import { TurnFixture, assistant, running, tool } from '@/features/chat/messages/turn/__tests__/fixtures';
import { childOf } from '@/features/session-panel/__tests__/task-stop-kit';
import { EmbedAgents } from './EmbedAgents';
import { EmbedPages, applyPageCommand } from './EmbedPages';
import { installTouchTranscript } from './touch-transcript';

const CHAT = 'chat-fixture';
const posted: { type: string; page?: unknown }[] = [];
const page = () => posted.filter(({ type }) => type === 'page').pop()?.page;
const command = (action: 'back' | 'stop') =>
  act(async () => applyPageCommand({ version: 1, type: 'page', chatId: CHAT, action }));

const agent = (id: string, description: string, over: object = {}) =>
  tool({ toolCallId: id, toolName: 'Task', args: { description, prompt: `Please: ${description}` }, ...over });
const work = (part: ReturnType<typeof tool>) => [assistant([part], `of-${part.toolCallId}`)];
let rendered = 0;

beforeEach(() => {
  posted.length = 0;
  world.realSteps = true;
  window.ReactNativeWebView = { postMessage: (json) => void posted.push(JSON.parse(json)) };
  installTouchTranscript();
});
afterEach(() => {
  delete window.ReactNativeWebView;
  delete document.documentElement.dataset.transcriptDensity;
});

async function showAgents(...agents: ReturnType<typeof agent>[]) {
  const messages = [assistant(agents, 'm-1', { running: true })];
  world.messages = messages;
  for (const { toolCallId } of agents) facade.agent(CHAT, toolCallId!);
  // A page is drawn beside the transcript, inside the app's runtime.
  render(
    <TurnFixture rootId={`page-${++rendered}`} messages={[]}>
      <EmbedPages chatId={CHAT}>
        <EmbedAgents>
          <TurnFixture rootId={`chat-${rendered}`} messages={messages} isRunning />
        </EmbedAgents>
      </EmbedPages>
    </TurnFixture>,
  );
  await settle();
}
const open = (name: RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await import('@/features/workspace-chat/SubagentTabBody');
  });

it('says on an agent’s row what it does now, and shows the work on its own page', async () => {
  world.tasks = [bg()];
  const reading = tool({ toolCallId: 'r', toolName: 'Read', args: { file_path: '/srv/app/ui/Row.tsx' }, ...running });
  await showAgents(agent('call-1', 'Check the layout', { ...running, messages: work(reading) }));
  expect(screen.getByTestId('chat-row-call-1')).toHaveTextContent('Reading Row.tsx');

  await open(/^Open Check the layout, running/);
  expect(screen.getByRole('dialog', { name: 'Check the layout' })).toHaveTextContent('Asked: Please: Check the layout');
  expect(page()).toEqual({ kind: 'agent', title: 'Check the layout', working: true, stop: 'ready' });

  await command('back');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(page()).toBeNull();
});

it('stops the agent of the page from the app’s footer', async () => {
  world.tasks = [bg()];
  await showAgents(agent('call-1', 'Check the layout', running));
  await open(/^Open Check the layout/);
  await command('stop');
  expect(page()).toMatchObject({ stop: 'stopping' });
  expect(facade.cancels()).toEqual([{ method: 'session/cancel', params: { sessionId: childOf(CHAT, 'call-1') } }]);
});

it('goes back from an agent’s own agent to the agent, and offers no Stop once it is done', async () => {
  const inner = agent('call-2', 'Read the tests', { result: 'All read' });
  await showAgents(agent('call-1', 'Check the layout', { result: 'It fits', messages: work(inner) }));
  expect(screen.getByTestId('chat-row-call-1')).toHaveTextContent('doneIt fits');
  await open(/^Open Check the layout, done/);
  expect(page()).toEqual({ kind: 'agent', title: 'Check the layout', working: false });

  fireEvent.click(screen.getByRole('button', { name: 'Worked, 1 agent' }));
  await open(/^Open Read the tests/);
  expect(page()).toMatchObject({ title: 'Read the tests', from: 'Check the layout' });
  await command('back');
  expect(page()).toMatchObject({ title: 'Check the layout' });
});
