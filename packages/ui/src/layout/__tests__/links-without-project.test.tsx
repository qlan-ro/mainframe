/** A file a chat without a project names opens by its full path: the chat's folder is known only where its reply is drawn. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AssistantRuntimeProvider, useExternalStoreRuntime, type ThreadMessage } from '@assistant-ui/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { TurnTranscript } from '@/features/chat/messages/turn/TurnTranscript';
import { RootTranscriptScope } from '@/features/chat/messages/turn/transcript-scope';
import { assistant, stamps, text, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { buildChatExtras } from '@/features/chat/runtime/chat-extras';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useSyncActiveBases } from '@/features/sessions/use-sync-active-bases';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { useLayoutStore } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { WorkspaceSurface } from '../surfaces/WorkspaceSurface';
import { ok } from './workspace-files-daemon';

const identity = vi.hoisted(() => ({ chatId: 'chat-fixture', noProject: true, worktreePath: '', projectPath: '' }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => identity }));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));
vi.mock('@/features/run/use-launch-actions', () => ({ useLaunchActions: () => ({ configs: [], scopeStatuses: {} }) }));
vi.mock('@/features/files/use-recent-files', () => ({ useRecentFiles: () => [] }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));
vi.mock('@/lib/lsp', () => ({ getLspLanguage: () => null, lspClientManager: {} }));

const FOLDER = '/data/scratch/c1';
const REPORT = '<h1>Corrected audit</h1>';
const DISK: Record<string, string> = {
  [`${FOLDER}/theo-10-20261231.html`]: REPORT,
  [`${FOLDER}/notes.txt`]: 'Audit notes',
  [`${FOLDER}/charts/spend.png`]: 'cG5n',
  [`${FOLDER}/../spec sheet.pdf`]: 'cGRm',
  [`${FOLDER}/data.csv`]: 'a,b\n1,2',
  '/Reports/logo.svg': '<svg/>',
};
const asked: string[] = [];

/** Knows files by their full path alone, and refuses a request that names a project or a chat. */
async function daemon(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { pathname, searchParams } = new URL(String(input));
  if (init?.method !== 'POST') {
    expect(pathname).toBe('/api/files/external');
    expect([...searchParams.keys()].filter((key) => key !== 'encoding')).toEqual(['path']);
    const path = searchParams.get('path')!;
    asked.push(path);
    return path in DISK ? ok({ content: DISK[path] }) : Response.json({ success: false, error: 'File not found' });
  }
  const { path, ticket, purpose, ...scope } = JSON.parse(String(init.body)) as Record<string, string>;
  if (ticket) return new Response(REPORT, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  expect(scope).toEqual({});
  asked.push(path!);
  const location = { absolutePath: path, access: 'external' };
  if (purpose === 'source') return ok({ ...location, content: REPORT });
  return ok({ ...location, documentId: 'd'.repeat(22), ticket: 'e'.repeat(43) });
}

type Place = Pick<Chat, 'scratchPath' | 'worktreePath' | 'boundProjectPath'>;

function App({ reply, place }: { reply: string; place?: Place }) {
  useSyncActiveBases(4321, useActiveIdentity());
  const chatConfig = { id: 'chat-fixture', projectId: 'mainframe-no-project', noProject: true, ...place };
  const state = { ...createChatThreadState('chat-fixture'), chatConfig: chatConfig as never };
  const messages: ThreadMessage[] = [
    user('Go'),
    assistant([text(reply)], 'reply', { stamps: stamps('user', ['answer']) }),
  ];
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    messages,
    extras: buildChatExtras({} as AcpChatController, 4321, state),
    onNew: async () => {},
  });
  return (
    <DaemonPortProvider port={4321}>
      <AssistantRuntimeProvider runtime={runtime}>
        <TooltipProvider>
          <RootTranscriptScope>
            <TurnTranscript />
          </RootTranscriptScope>
          <WorkspaceSurface visible />
          <Toaster />
        </TooltipProvider>
      </AssistantRuntimeProvider>
    </DaemonPortProvider>
  );
}
function show(reply: string, place: Place = { scratchPath: FOLDER }) {
  Object.assign(identity, { worktreePath: place.worktreePath, projectPath: place.boundProjectPath });
  render(<App reply={reply} place={place} />);
}
const tabs = () => useLayoutStore.getState().run?.panes[0]?.tabs.map((tab) => tab.path);

beforeEach(async () => {
  await import('@/features/editor/EditorTab');
  asked.length = 0;
  vi.stubGlobal('fetch', vi.fn(daemon));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:file');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  useUiPrefs.setState({ showMentionedFiles: false });
  useActiveBasesStore.getState().setActiveBases({}, null);
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null });
  onTestFinished(subscribeToFileIntents());
});
afterEach(() => {
  cleanup();
  toast.dismiss();
  vi.unstubAllGlobals();
});

const page = async () => expect(await screen.findByTestId('html-preview-frame')).toHaveAttribute('srcdoc', REPORT);
const picture = async () =>
  expect((await screen.findByTestId('viewer-image')).querySelector('img')).toHaveAttribute(
    'src',
    'data:image/png;base64,cG5n',
  );
const notes = async () => expect(await screen.findByText('Audit notes')).toBeVisible();
const pdf = async () => expect(await screen.findByLabelText('PDF viewer')).toHaveAttribute('src', 'blob:file');
const table = async () => expect(await screen.findByRole('table')).toHaveTextContent('12');
const drawing = async () => expect(await screen.findByAltText('SVG preview')).toBeVisible();

it.each<[kind: string, link: string, path: string, shown: () => Promise<void>]>([
  ['page by ./name', '[Corrected audit report](./theo-10-20261231.html)', `${FOLDER}/theo-10-20261231.html`, page],
  ['text by name:line', '[notes](notes.txt:1)', `${FOLDER}/notes.txt`, notes],
  ['picture by sub/name', '[chart](charts/spend.png)', `${FOLDER}/charts/spend.png`, picture],
  ['PDF by ../name with a space', '[spec](<../spec sheet.pdf>)', `${FOLDER}/../spec sheet.pdf`, pdf],
  ['CSV by file://', `[data](file://${FOLDER}/data.csv)`, `${FOLDER}/data.csv`, table],
  ['drawing by full path', '[logo](/Reports/logo.svg)', '/Reports/logo.svg', drawing],
])('opens a %s', async (_kind, link, path, shown) => {
  show(`See ${link}.`);
  fireEvent.click(screen.getByRole('link'));
  await shown();
  expect(tabs()).toEqual([path]);
  expect(new Set(asked)).toEqual(new Set([path]));
});

it.each<[link: string, where: string, target: string, place: Place]>([
  ['relative', 'its old folder', 'notes.txt', { boundProjectPath: FOLDER }],
  ['full', 'its old folder', `${FOLDER}/notes.txt`, { boundProjectPath: FOLDER }],
  ['relative', 'its worktree', 'notes.txt', { boundProjectPath: '/repo', worktreePath: FOLDER }],
])('opens a %s link of a fork that lost its project and works in %s', async (_link, _where, target, place) => {
  show(`See [notes](${target}).`, place);
  fireEvent.click(screen.getByRole('link'));
  await notes();
  expect(tabs()).toEqual([`${FOLDER}/notes.txt`]);
});

it('draws the page and the picture in the reply by their full paths', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private seen: IntersectionObserverCallback) {}
      observe() {
        this.seen([{ isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], this as never);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  useUiPrefs.setState({ showMentionedFiles: true });
  show(`The page is theo-10-20261231.html, the chart ![Spend](${FOLDER}/charts/spend.png)`);
  expect(await screen.findByTestId('chat-file-theo-10-20261231.html')).toBeVisible();
  expect(await screen.findByAltText('Spend')).toBeVisible();
  expect(asked.sort()).toEqual([`${FOLDER}/charts/spend.png`, `${FOLDER}/theo-10-20261231.html`]);
});

it.each([
  ['theo-10-20261231.html', 'Mainframe can’t tell where this page is.'],
  ['spend.png', 'Mainframe can’t tell where this file is.'],
  ['notes.txt', 'Mainframe can’t tell where this file is.'],
])('says in a sentence that %s can’t be placed while the folder is unknown', async (name, sentence) => {
  show(`See [it](./${name}).`, {});
  fireEvent.click(screen.getByRole('link'));
  expect(await screen.findByRole('alert')).toHaveTextContent(sentence);
  expect(await screen.findByTestId('toast-description')).toHaveTextContent(sentence);
  expect(asked).toEqual([]);
});
