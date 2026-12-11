import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render as rtlRender, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { HtmlEditorTab } from '../HtmlEditorTab';

let daemonIsLocal = true;
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => daemonIsLocal }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: vi.fn() }));
// useFileTabNotes -> useSendReview reads these contexts; neither provider is mounted.
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: undefined, chatId: undefined, projectPath: undefined }),
}));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threadListItem: () => ({ initialize: vi.fn() }) }),
}));

type CmProps = ComponentProps<typeof import('../inline-comments/CmEditorWithComments').CmEditorWithComments>;
vi.mock('../inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: CmProps) => (
    <div data-testid="cm-editor-mock" data-language={props.language}>
      {props.value}
    </div>
  ),
}));

const HTML = '<html><body><h1>Hello</h1></body></html>';

let fakeHost: FakeHostBridge;

const tab = () => (
  <HostProvider host={fakeHost}>
    <HtmlEditorTab value={HTML} path="site/index.html" onChange={vi.fn()} />
  </HostProvider>
);
const renderTab = () => rtlRender(tab(), { wrapper: TooltipProvider });

beforeEach(() => {
  daemonIsLocal = true;
  useActiveBasesStore.setState({ bases: { projectPath: '/Users/me/proj' } });
  fakeHost = new FakeHostBridge();
  vi.spyOn(fakeHost.fs, 'openPath').mockResolvedValue(undefined);
});

describe('HtmlEditorTab', () => {
  it('opens in a fully sandboxed srcdoc Preview and toggles to the html Source editor and back', async () => {
    const user = userEvent.setup();
    renderTab();
    const frame = screen.getByTestId('html-preview-frame');
    expect(frame.getAttribute('srcdoc')).toBe(HTML);
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(screen.queryByTestId('cm-editor-mock')).toBeNull();

    await user.click(screen.getByTestId('html-mode-edit'));
    const editor = screen.getByTestId('cm-editor-mock');
    expect(editor).toHaveTextContent(HTML);
    expect(editor).toHaveAttribute('data-language', 'html');
    expect(screen.queryByTestId('html-preview-frame')).toBeNull();

    await user.click(screen.getByTestId('html-mode-preview'));
    expect(screen.getByTestId('html-preview-frame')).toBeInTheDocument();
  });

  it('opens the absolute file path in the default browser, and is disabled on a remote daemon', async () => {
    const user = userEvent.setup();
    const { rerender } = renderTab();
    await user.click(screen.getByTestId('html-open-in-browser'));
    expect(fakeHost.fs.openPath).toHaveBeenCalledWith('/Users/me/proj/site/index.html');

    daemonIsLocal = false;
    rerender(tab());
    expect(screen.getByTestId('html-open-in-browser')).toBeDisabled();
  });
});
