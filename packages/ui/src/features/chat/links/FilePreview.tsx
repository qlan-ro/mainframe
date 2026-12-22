import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { getFileForView } from '@/lib/api/files';
import { getWorkspaceHtmlSource } from '@/lib/api/workspace-html';
import { fileOpenPaths, isHtmlFile } from '@/lib/files/file-ref';
import { imageMimeForPath } from '@/lib/files/local-image';
import { languageOfPath } from '@/lib/highlighter';
import { useHighlightedCode } from '@/lib/use-highlighted-code';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';
import { useActiveBasesStore, type ActiveFileTree } from '@/store/active-bases-store';
import { ChatFileBasesContext, useFileBases } from '../tools/chat-file-bases';
import { useTranscriptScope } from '../messages/turn/transcript-scope';
import { NestedPreviewTurnModel, useTurnModelReader } from '../messages/turn/turn-context';
import { readImage } from '../mentioned-files/use-chat-file';
import { PreviewDescription } from './LinkPreview';
import { findTurnDiff, previewExcerpt } from './file-preview-data';

export const FilePreviewMessage = createContext<string | undefined>(undefined);
export const FilePreviewTree = createContext<ActiveFileTree | null>(null);

const cache = new Map<string, Promise<string>>();
const CACHE_LIMIT = 128;

function readExcerpt(tree: ActiveFileTree, path: string, turn: string | undefined) {
  const key = JSON.stringify([tree.daemonId, tree.port, tree.projectId, tree.chatId, turn, path]);
  const cached = turn && cache.get(key);
  if (cached) return cached;
  const file = isHtmlFile(path)
    ? getWorkspaceHtmlSource({ projectId: tree.projectId, chatId: tree.chatId, path })
    : getFileForView(tree.port, tree.projectId, path, tree.chatId);
  const request = file.then(({ content }) => previewExcerpt(content));
  if (turn) {
    cache.set(key, request);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    void request.catch(() => {
      if (cache.get(key) === request) cache.delete(key);
    });
  }
  return request;
}

function FileExcerpt({ tree, path, turn }: { tree: ActiveFileTree; path: string; turn?: string }) {
  const [content, setContent] = useState<{ text: string; plain?: boolean }>();
  useEffect(() => {
    let active = true;
    void readExcerpt(tree, path, turn).then(
      (text) => {
        if (active) setContent(text ? { text } : { text: 'Empty file', plain: true });
      },
      () => {
        if (active) setContent({ text: 'Preview unavailable', plain: true });
      },
    );
    return () => {
      active = false;
    };
  }, [tree, path, turn]);
  const { text, plain } = content ?? { text: 'Loading preview…', plain: true };
  return <PreviewCode text={text} language={languageOfPath(path)} plain={plain} />;
}

function ImagePreview({ tree: { projectId, chatId }, path }: { tree: ActiveFileTree; path: string }) {
  const [image, setImage] = useState<string | null>();
  useEffect(() => {
    let active = true;
    void readImage({ projectId, chatId, path }).then(
      (next) => active && setImage(next),
      () => active && setImage(null),
    );
    return () => {
      active = false;
    };
  }, [projectId, chatId, path]);
  if (!image) return <PreviewCode text={image === null ? 'Preview unavailable' : 'Loading preview…'} plain />;
  return (
    <img src={image} alt="Image preview" className="max-h-52 max-w-full rounded-sm" onError={() => setImage(null)} />
  );
}

/**
 * The excerpt as a standalone Code Block: no step owns a link's preview, so it sits in the
 * tooltip outside any Trace. It wraps, is capped as the docs' Height example caps a block,
 * and takes no tab stop inside the tooltip. A status ("Loading preview…") is plain text.
 */
function PreviewCode({ text, language = '', plain = false }: { text: string; language?: string; plain?: boolean }) {
  const report = useContext(PreviewDescription);
  useLayoutEffect(() => {
    report?.(text);
  }, [report, text]);
  if (plain) return text;
  return <ExcerptBlock text={text} language={language} />;
}

function ExcerptBlock({ text, language }: { text: string; language: string }) {
  const lines = useHighlightedCode(text, language);
  return (
    <CodeBlock size="sm" data-testid="chat-link-file-excerpt">
      <CodeBlockContent wrap tabIndex={-1} className="max-h-52">
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

export function FilePreview({ path: rawPath }: { path: string }) {
  const ownTree = useContext(FilePreviewTree);
  const ownBases = useContext(ChatFileBasesContext);
  const activeTree = useActiveBasesStore((state) => state.tree);
  const bases = useFileBases();
  const { key, path } = fileOpenPaths(rawPath, bases);
  const scope = useTranscriptScope();
  const messageId = useContext(FilePreviewMessage);
  const readModel = useTurnModelReader();
  const nested = useContext(NestedPreviewTurnModel);
  const model = scope.ancestors.length
    ? nested?.ancestors === scope.ancestors
      ? nested.model
      : undefined
    : readModel?.();
  const turn = messageId ? model?.slices.get(messageId)?.turnKey : undefined;
  const diff = turn ? findTurnDiff(model, turn, key, bases) : undefined;
  if (diff) return <PreviewCode text={previewExcerpt(diff)} language="diff" />;
  const tree = ownTree ?? (ownBases ? null : activeTree);
  if (!tree) return <PreviewCode text="Preview unavailable" plain />;
  if (imageMimeForPath(path)) return <ImagePreview key={path} tree={tree} path={path} />;
  const identity = turn && JSON.stringify([scope.rootThreadId, scope.chatId, scope.subagentId, scope.ancestors, turn]);
  return <FileExcerpt key={JSON.stringify([tree, path, identity])} tree={tree} path={path} turn={identity} />;
}
