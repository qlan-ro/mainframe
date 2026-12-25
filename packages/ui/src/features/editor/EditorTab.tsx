import { useCallback, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ViewerShell } from '@/features/viewers/ViewerShell';
import type { EditorView } from '@codemirror/view';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { saveProjectFile } from '@/lib/api/files';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { isHtmlFile } from '@/lib/files/file-ref';
import { inferLanguage } from '@/lib/editor/file-types';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import { ViewerRouter } from '@/features/viewers/viewer-router';
import { lspClientManager, getLspLanguage } from '@/lib/lsp';
import type { EditorHistory } from './CmEditor';
import { EditorContextMenu } from './context-menu/EditorContextMenu';
import { DeletedOnDiskBanner, DiskConflictBanner, ReadOnlyBanner, SaveErrorBanner } from './editor-banners';
import { CmEditorWithComments } from './inline-comments/CmEditorWithComments';
import { SourceTabNotes, useFileNotes } from './inline-comments/use-file-notes';
import { MarkdownEditorTab } from './MarkdownEditorTab';
import { useEditorSource } from './use-editor-source';
import { SaveStatusChip } from './SaveStatusChip';
import { useFileWatchReload } from './use-file-watch-reload';
import { useLspDocument } from './use-lsp-document';

interface EditorTabProps {
  active?: boolean;
  htmlIdentity?: string;
  tabId: string;
  path: string;
  openRequest?: number;
  /** When true, the editor is opened in read-only mode and a visual indicator is shown. */
  readOnly?: boolean;
}

function HtmlSourceNotes({ identity, children }: { identity?: string; children: ReactNode }) {
  const notes = useFileNotes();
  const [target, setTarget] = useState(identity);
  if (target !== identity) {
    setTarget(identity);
    if (target) notes.clearAll();
  }
  return <SourceTabNotes value={notes}>{children}</SourceTabNotes>;
}

export function EditorTab(props: EditorTabProps) {
  const identity = useActiveIdentity();
  const bufferKey = editorBufferKey(props.path, identity);
  const html = isHtmlFile(props.path);
  const historyRef = useRef<EditorHistory | null>(null);
  const key = JSON.stringify([bufferKey, identity.chatId, html ? props.path : null]);
  const editor =
    props.active === false ? null : (
      <EditorFile
        key={key}
        {...props}
        bufferKey={bufferKey}
        identity={identity}
        historyRef={html ? historyRef : undefined}
      />
    );
  return html ? <HtmlSourceNotes identity={props.htmlIdentity}>{editor}</HtmlSourceNotes> : editor;
}

type EditorFileProps = EditorTabProps & {
  historyRef?: RefObject<EditorHistory | null>;
  bufferKey: string;
  identity: ReturnType<typeof useActiveIdentity>;
};

function useFileEdits({ path, tabId, bufferKey, identity }: EditorFileProps, readOnly: boolean, onSaved: () => void) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const setBuffer = useEditorStore((s) => s.setBuffer);
  const promoteTab = useLayoutStore((s) => s.promoteFileTab);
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
      if (readOnly || !projectId) return;
      const store = useEditorStore.getState();
      const saving = store.getBuffer(bufferKey);
      try {
        await saveProjectFile(port, projectId, path, value, folderScope(chatId, draftFolder));
        onSaved();
        if (!saving || store.getBuffer(bufferKey) !== saving) {
          store.rebaseBuffer(bufferKey, value);
          return;
        }
        setBuffer(bufferKey, value, false);
        setSaveError(null);
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : String(error));
      }
    },
    [bufferKey, port, projectId, path, chatId, draftFolder, setBuffer, readOnly, onSaved],
  );
  return { saveError, onChange, onSave, readOnly };
}

function useFileEditor(props: EditorFileProps) {
  const { path, openRequest, identity, tabId } = props;
  const { projectId, chatId, draftFolder, projectPath } = identity;
  const port = useDaemonPort();
  const base = identity.worktreePath ?? projectPath;
  const { state, reload, bufferKey, writePath } = useEditorSource(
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
  const { lspReady, extraExtensions } = useLspDocument({
    path: writePath,
    projectId: scoped,
    projectPath,
    chatId,
    draftFolder,
    loadedValue: state.status === 'ready' ? state.value : null,
  });
  const language = scoped ? getLspLanguage(path) : null;
  const lspConfig = scoped && language ? { projectId: scoped, language, lspReady } : undefined;
  const { saveError, ...edits } = useFileEdits(
    { ...props, path: writePath, bufferKey },
    !!props.readOnly || external,
    watch.onSaved,
  );
  const documentKey = isHtmlFile(path) ? bufferKey : undefined;
  const historyRef = edits.readOnly ? undefined : props.historyRef;
  return { state, buffer, historyRef, documentKey, viewRef, watch, lspConfig, extraExtensions, edits, saveError };
}

function EditorFile(props: EditorFileProps) {
  const { path } = props;
  const editor = useFileEditor(props);
  const { state, watch, saveError } = editor;
  if (state.status !== 'ready') {
    const ink = state.status === 'error' ? 'text-fail' : 'text-muted-foreground';
    return (
      <div data-testid="editor-tab" className={`flex h-full items-center justify-center text-sm ${ink}`}>
        {state.status === 'error' ? state.message : 'Loading…'}
      </div>
    );
  }
  const outsideProject = state.external && props.identity.projectId !== undefined;
  return (
    <div data-testid="editor-tab" className="flex h-full flex-col overflow-hidden">
      {saveError !== null && <SaveErrorBanner message={saveError} />}
      {watch.deletedOnDisk && <DeletedOnDiskBanner />}
      {watch.diskConflict !== null && <DiskConflictBanner onReload={watch.reload} onKeepMine={watch.keepMine} />}
      <ViewerRouter
        path={path}
        renderCode={() => (
          <SourceEditor path={path} value={state.value} outsideProject={outsideProject} editor={editor} />
        )}
      />
    </div>
  );
}

interface SourceProps {
  path: string;
  value: string;
  outsideProject: boolean;
  editor: ReturnType<typeof useFileEditor>;
}

function SourceEditor({ path, value, outsideProject, editor }: SourceProps) {
  const { buffer, edits, viewRef, lspConfig, extraExtensions } = editor;
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const language = inferLanguage(path);
  const dirty = !edits.readOnly && (buffer?.dirty ?? false);
  const readOnlyBanner = edits.readOnly && <ReadOnlyBanner outsideProject={outsideProject} />;
  if (language === 'markdown') {
    return (
      <>
        {readOnlyBanner}
        <MarkdownEditorTab value={buffer?.value ?? value} path={path} dirty={dirty} {...edits} />
      </>
    );
  }
  return (
    <ViewerShell path={path} status={`Ln ${cursor.line}, Col ${cursor.col}`} actions={<SaveStatusChip dirty={dirty} />}>
      {readOnlyBanner}
      <EditorContextMenu
        filePath={path}
        viewRef={viewRef}
        providers={lspConfig ? lspClientManager : undefined}
        lspConfig={lspConfig}
      >
        <CmEditorWithComments
          value={value}
          historyRef={editor.historyRef}
          documentKey={editor.documentKey}
          language={language}
          {...edits}
          onCursorChange={(line, col) => setCursor({ line, col })}
          path={path}
          filePath={path}
          extraExtensions={extraExtensions}
          onViewReady={(v) => {
            viewRef.current = v;
          }}
        />
      </EditorContextMenu>
    </ViewerShell>
  );
}
