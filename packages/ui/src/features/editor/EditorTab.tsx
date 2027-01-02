import { CenteredState } from '@/features/shared/CenteredState';
import { useCallback, useRef, useState, type ReactNode, type RefObject } from 'react';
import { KeptFile } from '@/features/viewers/kept-file';
import { ViewerShell } from '@/features/viewers/ViewerShell';
import { openSearchPanel } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { saveProjectFile } from '@/lib/api/files';
import { announceTreeChange } from '@/features/review/use-tree-signals';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { isHtmlFile } from '@/lib/files/file-ref';
import { inferLanguage } from '@/lib/editor/file-types';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import { ViewerRouter } from '@/features/viewers/viewer-router';
import { getLspLanguage } from '@/lib/lsp';
import type { EditorHistory } from './CmEditor';
import { EditorContextMenu } from './context-menu/EditorContextMenu';
import {
  DeletedOnDiskBanner,
  DiskConflictBanner,
  ReadOnlyBanner,
  ReadErrorBanner,
  SaveErrorBanner,
} from './editor-banners';
import { CmEditorWithComments } from './inline-comments/CmEditorWithComments';
import { MarkdownEditorTab } from './MarkdownEditorTab';
import { useEditorSource } from './use-editor-source';
import { EDITOR_COMMENT, EditorFind, Unsaved } from './EditorFind';
import { useFileWatchReload } from './use-file-watch-reload';
import { useLspDocument } from './use-lsp-document';

interface EditorTabProps {
  active?: boolean;
  tabId: string;
  path: string;
  openRequest?: number;
  /** When true, the editor is opened in read-only mode and a visual indicator is shown. */
  readOnly?: boolean;
  /** For a file that also has a preview: the choice between the two. */
  view?: ReactNode;
  /** Opens with its search, or with Comment on. */
  start?: 'find' | 'comment';
  onStarted?: () => void;
}

export function EditorTab(props: EditorTabProps) {
  const identity = useActiveIdentity();
  const bufferKey = editorBufferKey(props.path, identity);
  const html = isHtmlFile(props.path);
  const historyRef = useRef<EditorHistory | null>(null);
  const key = JSON.stringify([bufferKey, identity.chatId, html ? props.path : null]);
  if (props.active === false) return null;
  return (
    <EditorFile
      key={key}
      {...props}
      bufferKey={bufferKey}
      identity={identity}
      historyRef={html ? historyRef : undefined}
    />
  );
}

type EditorFileProps = EditorTabProps & {
  historyRef?: RefObject<EditorHistory | null>;
  bufferKey: string;
  identity: ReturnType<typeof useActiveIdentity>;
};

const saves = new Map<string, Promise<string>>();

function queueSave(key: string, value: string, deleted: boolean, put: (expected?: string) => Promise<void>) {
  const store = useEditorStore.getState();
  const base = store.getBuffer(key)?.base;
  const daemon = getActiveDaemon().id;
  async function write(previous?: string) {
    if (getActiveDaemon().id !== daemon) throw new Error('The worker changed.');
    const before = store.getBuffer(key)?.base;
    const followsSave = previous !== undefined && before === previous;
    if (before !== base && !followsSave) throw new Error('File changed on disk');
    await put(deleted && !followsSave ? undefined : before);
    const buffer = store.getBuffer(key);
    if (buffer && buffer.base === before) {
      if (buffer.value === value) store.setBuffer(key, value, false);
      else if (buffer.dirty) store.rebaseBuffer(key, value);
    }
    announceTreeChange();
    return value;
  }
  const prior = saves.get(key);
  const current = prior ? prior.then(write, () => write()) : write();
  saves.set(key, current);
  return current.finally(() => {
    if (saves.get(key) === current) saves.delete(key);
  });
}

function useFileEdits(
  { path, tabId, bufferKey, identity }: EditorFileProps,
  readOnly: boolean,
  watch: ReturnType<typeof useFileWatchReload>,
) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const setBuffer = useEditorStore((s) => s.setBuffer);
  const promoteTab = useLayoutStore((s) => s.keepTab);
  const port = useDaemonPort();
  const { projectId, chatId, draftFolder } = identity;
  const onChange = useCallback(
    (value: string) => {
      if (readOnly) return;
      setBuffer(bufferKey, value, true);
      promoteTab(tabId);
    },
    [bufferKey, setBuffer, promoteTab, tabId, readOnly],
  );
  const onSave = useCallback(
    async (value: string) => {
      if (readOnly || !projectId || watch.readError !== null || watch.diskConflict) return;
      try {
        await queueSave(bufferKey, value, watch.deletedOnDisk, (expected) =>
          saveProjectFile(port, projectId, path, value, folderScope(chatId, draftFolder), expected),
        );
        watch.onSaved();
        setSaveError(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message === 'File changed on disk') {
          setSaveError(null);
          watch.retry();
        } else setSaveError(message);
      }
    },
    [bufferKey, port, projectId, path, chatId, draftFolder, readOnly, watch],
  );
  return { saveError, onChange, onSave, readOnly };
}

function useFileEditor(props: EditorFileProps) {
  const { path, openRequest, identity, tabId } = props;
  const { projectId, chatId, draftFolder, projectPath } = identity;
  const port = useDaemonPort();
  const base = identity.worktreePath ?? projectPath;
  const { state, reload, retryLoad, bufferKey, writePath } = useEditorSource(
    { path, projectId, chatId, draftFolder, port, tabId, base },
    props.bufferKey,
    openRequest,
  );
  const external = state.status === 'ready' && state.external;
  const scoped = state.status === 'ready' && !external ? projectId : undefined;
  const buffer = useEditorStore((s) => (external ? undefined : s.getBuffer(bufferKey)));
  const viewRef = useRef<EditorView | null>(null);
  const watch = useFileWatchReload({
    path: writePath,
    bufferKey,
    enabled: !!scoped,
    port,
    projectId,
    chatId,
    draftFolder,
    viewRef,
    onSilentReload: reload,
  });
  const lsp = useLspDocument({
    path: writePath,
    projectId: scoped,
    projectPath,
    chatId,
    draftFolder,
    loadedValue: state.status === 'ready' ? state.value : null,
  });
  const language = scoped ? getLspLanguage(path) : null;
  const lspConfig = scoped && language ? { projectId: scoped, language, lspReady: lsp.lspReady } : undefined;
  const { saveError, ...edits } = useFileEdits(
    { ...props, path: writePath, bufferKey },
    !!props.readOnly || external || (state.status === 'ready' && !!state.invalidUtf8),
    watch,
  );
  const documentKey = isHtmlFile(path) ? bufferKey : undefined;
  const historyRef = edits.readOnly ? undefined : props.historyRef;
  return { state, retryLoad, buffer, historyRef, documentKey, viewRef, watch, lspConfig, lsp, edits, saveError };
}

function EditorFile(props: EditorFileProps) {
  const { path, view, start, onStarted } = props;
  const editor = useFileEditor(props);
  const { state, watch, saveError, retryLoad } = editor;
  if (state.status !== 'ready') {
    return (
      <div data-testid="editor-tab" className="h-full">
        {state.status === 'error' ? (
          <CenteredState
            state="failed"
            message="Couldn’t open this file"
            reason={state.message}
            onRetry={retryLoad}
            testId="editor-retry"
          />
        ) : (
          <CenteredState state="loading" message="Loading the file…" onRetry={retryLoad} testId="editor-retry" />
        )}
      </div>
    );
  }
  const outsideProject = state.external && !state.keptAt && props.identity.projectId !== undefined;
  return (
    <KeptFile value={state.keptAt}>
      <div data-testid="editor-tab" className="flex h-full flex-col overflow-hidden">
        {saveError !== null && <SaveErrorBanner message={saveError} />}
        {watch.readError !== null && <ReadErrorBanner message={watch.readError} retry={watch.retry} />}
        {watch.deletedOnDisk && <DeletedOnDiskBanner />}
        {watch.diskConflict !== null && <DiskConflictBanner onReload={watch.reload} onKeepMine={watch.keepMine} />}
        <ViewerRouter
          path={path}
          renderCode={() => (
            <SourceEditor
              path={path}
              value={state.value}
              outsideProject={outsideProject}
              editor={editor}
              view={view}
              start={start}
              onStarted={onStarted}
            />
          )}
        />
      </div>
    </KeptFile>
  );
}

interface SourceProps extends Pick<EditorTabProps, 'view' | 'start' | 'onStarted'> {
  path: string;
  value: string;
  outsideProject: boolean;
  editor: ReturnType<typeof useFileEditor>;
}

function SourceEditor({ path, value, outsideProject, editor, view, start, onStarted }: SourceProps) {
  const { buffer, edits, viewRef, lspConfig, lsp } = editor;
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const language = inferLanguage(path);
  const dirty = !edits.readOnly && (buffer?.dirty ?? false);
  const readOnlyBanner = edits.readOnly && (
    <ReadOnlyBanner
      outsideProject={outsideProject}
      invalidUtf8={editor.state.status === 'ready' && editor.state.invalidUtf8}
    />
  );
  if (language === 'markdown') {
    return (
      <>
        {readOnlyBanner}
        <MarkdownEditorTab base={buffer?.base} value={buffer?.value ?? value} path={path} dirty={dirty} {...edits} />
      </>
    );
  }
  return (
    <ViewerShell
      path={path}
      tools={
        <>
          {view}
          <EditorFind />
        </>
      }
      comment={EDITOR_COMMENT}
      startsOn={start === 'comment' ? 'comment' : undefined}
      facts={[`Ln ${cursor.line}, Col ${cursor.col}`, dirty && <Unsaved key="unsaved" />]}
    >
      {readOnlyBanner}
      <EditorContextMenu
        filePath={path}
        viewRef={viewRef}
        providers={lspConfig ? lsp.providers : undefined}
        lspConfig={lspConfig}
      >
        <CmEditorWithComments
          value={value}
          base={buffer?.base}
          liveText={buffer?.value ?? value}
          historyRef={editor.historyRef}
          documentKey={editor.documentKey}
          language={language}
          {...edits}
          onCursorChange={(line, col) => setCursor({ line, col })}
          path={path}
          filePath={path}
          extraExtensions={lsp.extraExtensions}
          onViewReady={(v) => {
            viewRef.current = v;
            if (start === 'find') openSearchPanel(v);
            if (start) onStarted?.();
          }}
        />
      </EditorContextMenu>
    </ViewerShell>
  );
}
