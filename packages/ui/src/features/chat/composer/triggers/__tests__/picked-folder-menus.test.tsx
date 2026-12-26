/**
 * The / and @ menus offer what is in the folder the session works in. Only the daemon is fake: it finds a file's
 * folder as `workspace/scope.rs` does, and reads agents and skills from the `projectPath` it is given.
 */
import { useRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AssistantRuntimeProvider, ComposerPrimitive } from '@assistant-ui/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DraftFolderPicker } from '@/features/chat/composer/strips/DraftFolderPicker';
import { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { PORT, makeChat, makeFakeAcpClient, makeFakeWs } from '@/features/chat/controller/__tests__/acp-test-kit';
import { useChatThreadRuntime } from '@/features/chat/runtime/use-chat-thread-runtime';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import {
  patchDraftConfig,
  setDraftConfig,
  useDraftConfig,
  useDraftConfigStore,
} from '@/features/sessions/runtime/draft-config';
import { SkillsProvider } from '@/features/skills/use-chat-skills';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { ComposerTriggers } from '../ComposerTriggers';

const FRONTEND = '/src/frontend';
const API = '/src/api';
const WORKTREE = '/src/frontend/.worktrees/feature';
const DRAFT = '__LOCALID_1';
const NAME: Record<string, string> = { [FRONTEND]: 'frontend', [API]: 'api', [WORKTREE]: 'worktree' };
const original = getActiveDaemon();
let chats: Record<string, Chat>;

const ok = (data: unknown) => Response.json({ success: true, data });
const refuse = (error: string) => Response.json({ success: false, error }, { status: 400 });

function searchFiles(chatId: string | null, folder: string | null) {
  if (chatId && folder) return refuse('chatId and folder cannot be combined');
  const chat = chatId ? chats[chatId] : undefined;
  if (chatId && !chat) return refuse('Unknown chat');
  const file = `${NAME[folder ?? chat?.worktreePath ?? chat?.boundProjectPath ?? FRONTEND]}-main.ts`;
  return ok([{ name: file, path: `src/${file}`, type: 'file', exact: false }]);
}
async function daemon(input: string) {
  const { pathname, searchParams: query } = new URL(input);
  const inFolder = NAME[query.get('projectPath') ?? ''];
  switch (pathname) {
    case '/api/projects':
      return ok([{ id: 'nw', name: 'Northwind', path: FRONTEND, kind: 'named', createdAt: '', lastOpenedAt: '' }]);
    case '/api/projects/nw/folders':
      return ok([FRONTEND, API]);
    case '/api/projects/nw/search/files':
      return searchFiles(query.get('chatId'), query.get('folder'));
    case '/api/adapters/claude/agents':
      return ok([{ name: `${inFolder}-agent`, description: 'Reviews' }]);
    case '/api/adapters/claude/skills':
      return ok([{ name: `${inFolder}-skill`, displayName: 'Skill', description: 'Does it' }]);
    case '/api/chats/c1':
      return ok(chats.c1);
    default:
      return ok([]);
  }
}

function Composer({ controller }: { controller: AcpChatController }) {
  const runtime = useChatThreadRuntime(controller, PORT, { active: true });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draft = useDraftConfig(DRAFT);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <SkillsProvider>
        {draft && <DraftFolderPicker localId={DRAFT} projectId="nw" draft={draft} />}
        <ComposerTriggers textareaRef={textareaRef}>
          <ComposerPrimitive.Root>
            <ComposerPrimitive.Input ref={textareaRef} data-testid="composer-input" />
          </ComposerPrimitive.Root>
        </ComposerTriggers>
      </SkillsProvider>
    </AssistantRuntimeProvider>
  );
}

async function open(chatId: string) {
  const ws = makeFakeWs().fakeClient;
  const controller = new AcpChatController(
    chatId,
    PORT,
    ws,
    () => makeFakeAcpClient(),
    async () => API,
  );
  render(
    <DaemonPortProvider port={PORT}>
      <TooltipProvider>
        <Composer controller={controller} />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  await act(async () => {});
}
async function openDraft() {
  setDraftConfig(DRAFT, { projectId: 'nw', adapterId: 'claude' });
  await open(DRAFT);
}
async function openChat(place: Partial<Chat>) {
  chats.c1 = makeChat({ id: 'c1', projectId: 'nw', ...place });
  await open('c1');
}

/** Waits until typing `typed` lists `row` and nothing else. */
async function expectMenu(typed: string, row: string) {
  const target = { value: typed, selectionStart: typed.length, selectionEnd: typed.length };
  fireEvent.change(screen.getByTestId('composer-input'), { target });
  const rows = () => screen.queryAllByRole('option').map((option) => option.dataset.testid);
  await waitFor(() => expect(rows()).toEqual([row]), { timeout: 3000 });
}
async function expectMenus(folder: string) {
  await expectMenu('/', `composer-skill-item-${folder}-skill`);
  await expectMenu('@', `composer-file-item-${folder}-agent`);
  await expectMenu('@main', `composer-file-item-src/${folder}-main.ts`);
}

beforeEach(() => {
  chats = {};
  vi.stubGlobal('fetch', daemon);
  setActiveDaemon({ ...original, baseUrl: `http://127.0.0.1:${PORT}` });
  useProjectsStore.setState({ projects: [], loading: true, listed: false });
  useDraftConfigStore.setState({ drafts: new Map() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setActiveDaemon(original);
});

it('an unsent session is offered what the first folder has, then what the folder picked next has', async () => {
  await openDraft();
  await expectMenus('frontend');
  fireEvent.pointerDown(screen.getByTestId('composer-folder-picker'), { button: 0 });
  fireEvent.click(await screen.findByTestId('composer-folder-option-1'));
  await expectMenus('api');
});

it('an unsent session set to an existing worktree is offered the worktree’s', async () => {
  await openDraft();
  // What picking an existing worktree in the branch menu stores (`draft-environment.ts`).
  act(() => patchDraftConfig(DRAFT, { worktreePath: WORKTREE, branchName: 'feature' }));
  await expectMenus('worktree');
});

it.each([
  ['the second folder', { boundProjectPath: API }, 'api'],
  ['a worktree', { boundProjectPath: FRONTEND, worktreePath: WORKTREE }, 'worktree'],
])('a running session in %s is offered that folder’s', async (_place, place, folder) => {
  await openChat(place);
  await expectMenus(folder);
});
