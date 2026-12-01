import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { getProjectFile } from '@/lib/api/files';
import { useActiveBasesStore, type ActiveFileTree } from '@/store/active-bases-store';
import { ChatFileBasesContext, useFileBases } from '../tools/chat-file-bases';
import { useTranscriptScope } from '../messages/turn/transcript-scope';
import { NestedPreviewTurnModel, useTurnModelReader } from '../messages/turn/turn-context';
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
  const request = getProjectFile(tree.port, tree.projectId, path, tree.chatId).then(previewExcerpt);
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
  const [content, setContent] = useState<string>();
  useEffect(() => {
    let active = true;
    void readExcerpt(tree, path, turn).then(
      (text) => {
        if (active) setContent(text || 'Empty file');
      },
      () => {
        if (active) setContent('Preview unavailable');
      },
    );
    return () => {
      active = false;
    };
  }, [tree, path, turn]);
  return <PreviewCode text={content ?? 'Loading preview…'} />;
}

function PreviewCode({ text, plain = false }: { text: string; plain?: boolean }) {
  const report = useContext(PreviewDescription);
  useLayoutEffect(() => {
    report?.(text);
  }, [report, text]);
  if (plain) return text;
  return <pre className="max-h-52 overflow-hidden whitespace-pre-wrap break-all font-mono">{text}</pre>;
}

export function FilePreview({ path }: { path: string }) {
  const ownTree = useContext(FilePreviewTree);
  const ownBases = useContext(ChatFileBasesContext);
  const activeTree = useActiveBasesStore((state) => state.tree);
  const bases = useFileBases();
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
  const diff = turn ? findTurnDiff(model, turn, path, bases) : undefined;
  if (diff) return <PreviewCode text={previewExcerpt(diff)} />;
  const tree = ownTree ?? (ownBases ? null : activeTree);
  if (!tree) return <PreviewCode text="Preview unavailable" plain />;
  const identity = turn && JSON.stringify([scope.rootThreadId, scope.chatId, scope.subagentId, scope.ancestors, turn]);
  return <FileExcerpt key={JSON.stringify([tree, path, identity])} tree={tree} path={path} turn={identity} />;
}
