/**
 * SmartLink's file-reference branch (#355): a transcript link whose target is
 * a file path renders as `FileRefLink` and opens through the `open-file`
 * surface intent instead of the OS shell.
 *
 * Mock strategy: mirrors `smart-actions/__tests__/url-chip-menu.test.tsx` —
 * module-mock `@/store/surface-intents` and `@/lib/host`, render `SmartLink`
 * directly with no chat providers mounted (the four non-chat surfaces that
 * share this anchor never mount `SmartActionsProvider` either).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const { readProjectFile } = vi.hoisted(() => ({
  readProjectFile: vi.fn<(port: number, project: string, path: string, chat?: string) => Promise<string>>(),
}));
vi.mock('@/lib/api/files', () => ({ getProjectFile: readProjectFile }));

const emitSurfaceIntent = vi.fn();
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: (intent: unknown) => emitSurfaceIntent(intent) }));

const openExternal = vi.fn(() => Promise.resolve());
vi.mock('@/lib/host', () => ({ useHost: () => ({ shell: { openExternal } }) }));

import { ChatFileBasesContext } from '../../tools/chat-file-bases';
import { FilePreviewMessage } from '../../links/FilePreview';
import { NestedTurnsProvider } from '../../messages/turn/nested-turns';
import { NestedTranscriptScope } from '../../messages/turn/transcript-scope';
import { NO_CHILDREN } from '../../messages/turn/live-children';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { normalizeMessages } from '../../view-model/aui-bridge';
import { SmartLink } from '../../smart-actions/SmartLink';
import { useActiveBasesStore } from '@/store/active-bases-store';

beforeEach(() => {
  readProjectFile.mockReset();
  emitSurfaceIntent.mockReset();
  openExternal.mockClear();
  useActiveBasesStore.setState({ bases: { projectPath: '/repo' }, scopeKey: null });
});

describe('SmartLink — file targets open via the intent bus', () => {
  it('an absolute in-project href emits open-file and never calls openExternal', () => {
    render(<SmartLink href="/repo/src/a.ts">a.ts</SmartLink>);
    fireEvent.click(screen.getByRole('link', { name: 'a.ts' }));

    expect(emitSurfaceIntent).toHaveBeenCalledWith({
      type: 'open-file',
      path: '/repo/src/a.ts',
      line: undefined,
      character: undefined,
    });
    expect(emitSurfaceIntent).toHaveBeenCalledTimes(1);
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('a project-relative href does the same', () => {
    render(<SmartLink href="src/a.ts">a.ts</SmartLink>);
    fireEvent.click(screen.getByRole('link', { name: 'a.ts' }));

    expect(emitSurfaceIntent).toHaveBeenCalledWith({
      type: 'open-file',
      path: 'src/a.ts',
      line: undefined,
      character: undefined,
    });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('a file:// href does the same', () => {
    render(<SmartLink href="file:///repo/src/a.ts">a.ts</SmartLink>);
    fireEvent.click(screen.getByRole('link', { name: 'a.ts' }));

    expect(emitSurfaceIntent).toHaveBeenCalledWith({
      type: 'open-file',
      path: 'file:///repo/src/a.ts',
      line: undefined,
      character: undefined,
    });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('a path:line:col target emits the 0-based reveal position', () => {
    render(<SmartLink href="/repo/src/a.ts:42:7">a.ts:42</SmartLink>);
    fireEvent.click(screen.getByRole('link', { name: 'a.ts:42' }));

    expect(emitSurfaceIntent).toHaveBeenCalledWith({
      type: 'open-file',
      path: '/repo/src/a.ts',
      line: 41,
      character: 6,
    });
  });

  it('renders the authored markdown text, not a helper-derived label', () => {
    render(<SmartLink href="/repo/src/a.ts">click here</SmartLink>);
    expect(screen.getByRole('link', { name: 'click here' })).toBeInTheDocument();
  });
});

describe('SmartLink — file-reference context menu', () => {
  it('offers Open file plus the two copy-path items, and nothing web-link-shaped', () => {
    render(<SmartLink href="/repo/src/a.ts">a.ts</SmartLink>);
    fireEvent.contextMenu(screen.getByRole('link', { name: 'a.ts' }));

    expect(screen.getByTestId('chat-fileref-open-src/a.ts')).toBeInTheDocument();
    expect(screen.getByTestId('chat-fileref-copy-absolute-src/a.ts')).toBeInTheDocument();
    expect(screen.getByTestId('chat-fileref-copy-relative-src/a.ts')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-link-open')).toBeNull();
    expect(screen.queryByTestId('chat-link-copy')).toBeNull();
  });

  it('shows no hover Copy-URL button', () => {
    render(<SmartLink href="/repo/src/a.ts">a.ts</SmartLink>);
    expect(screen.queryByTestId('chat-link-copy-url')).toBeNull();
  });
});

describe('SmartLink — genuine web links are unaffected', () => {
  it('an https href is a web link: a workspace tab, and the link menu', () => {
    render(<SmartLink href="https://example.com">example</SmartLink>);
    const anchor = screen.getByRole('link', { name: 'example' });

    fireEvent.click(anchor);
    expect(emitSurfaceIntent).toHaveBeenCalledWith({ type: 'open-url-tab', url: 'https://example.com' });
    expect(openExternal).not.toHaveBeenCalled();

    fireEvent.contextMenu(anchor);
    expect(screen.getByTestId('chat-link-copy')).toBeInTheDocument();
    expect(screen.getByTestId('chat-link-open')).toBeInTheDocument();
  });
});

describe('SmartLink — a file link in a chat tab of another worktree', () => {
  it('copies and opens this chat’s own file', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(
      <ChatFileBasesContext.Provider value={{ worktreePath: '/wt/kid', projectPath: '/repo' }}>
        <SmartLink href="src/a.ts">a.ts</SmartLink>
      </ChatFileBasesContext.Provider>,
    );
    const link = screen.getByRole('link', { name: 'a.ts' });
    fireEvent.click(link);
    expect(emitSurfaceIntent).toHaveBeenCalledWith(expect.objectContaining({ path: '/wt/kid/src/a.ts' }));

    fireEvent.contextMenu(link);
    fireEvent.click(screen.getByTestId('chat-fileref-copy-absolute-src/a.ts'));
    await Promise.resolve();
    expect(writeText).toHaveBeenLastCalledWith('/wt/kid/src/a.ts');
  });
});

it('reads the file only after its path preview opens', async () => {
  readProjectFile.mockResolvedValue('export const port = 5173;');
  useActiveBasesStore.setState({
    tree: { daemonId: 'test', port: 4321, projectId: 'project', chatId: 'chat' },
  });
  const view = render(<SmartLink href="src/server.ts">src/server.ts</SmartLink>);
  try {
    expect(readProjectFile).not.toHaveBeenCalled();
    fireEvent.focus(screen.getByRole('link', { name: 'src/server.ts' }));
    const card = screen.getByRole('tooltip');
    const excerpt = await within(card).findByText('export const port = 5173;');
    expect(excerpt).toBeVisible();
    expect(document.getElementById(screen.getByRole('link').getAttribute('aria-describedby')!)).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.getByRole('link', { name: 'src/server.ts' })).toHaveAccessibleDescription(
      'export const port = 5173;',
    );
    expect(readProjectFile).toHaveBeenCalledWith(4321, 'project', 'src/server.ts', 'chat');
  } finally {
    view.unmount();
    useActiveBasesStore.setState({ tree: null });
  }
});

it('uses the nested turn diff and reuses the fallback read on reopening', async () => {
  readProjectFile.mockResolvedValue('fallback text');
  const scope = { rootThreadId: 'parent', ancestors: ['nested'], pendingToolIds: new Set<string>() };
  const messages = normalizeMessages([
    { id: 'prompt', role: 'user', content: [{ type: 'text', text: 'Edit a file' }] },
    {
      id: 'reply',
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'edit',
          toolName: 'Edit',
          args: { file_path: '/repo/src/edited.ts', old_string: 'old text', new_string: 'changed text' },
          result: 'ok',
        },
        { type: 'text', text: 'See the files' },
      ],
    },
  ]);
  const model = buildTurns(messages, { ...scope, isRunning: true });
  useActiveBasesStore.setState({
    tree: { daemonId: 'test', port: 4321, projectId: 'project', chatId: 'chat' },
  });
  const view = render(
    <NestedTranscriptScope messageId="parent-message" toolCallId="task" live cancelled={false}>
      <NestedTurnsProvider model={model} liveChildren={NO_CHILDREN}>
        <FilePreviewMessage.Provider value="reply">
          <SmartLink href="src/edited.ts">edited</SmartLink>
          <SmartLink href="src/fallback.ts">fallback</SmartLink>
        </FilePreviewMessage.Provider>
      </NestedTurnsProvider>
    </NestedTranscriptScope>,
  );
  try {
    const edited = screen.getByRole('link', { name: 'edited' });
    fireEvent.focus(edited);
    expect(within(screen.getByRole('tooltip')).getByText(/\+changed text/)).toBeVisible();
    expect(readProjectFile).not.toHaveBeenCalled();
    fireEvent.keyDown(edited, { key: 'Escape' });
    const fallback = screen.getByRole('link', { name: 'fallback' });
    fireEvent.focus(fallback);
    await within(screen.getByRole('tooltip')).findByText('fallback text');
    fireEvent.keyDown(fallback, { key: 'Escape' });
    fireEvent.focus(fallback);
    await within(screen.getByRole('tooltip')).findByText('fallback text');
    expect(readProjectFile).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    useActiveBasesStore.setState({ tree: null });
  }
});
