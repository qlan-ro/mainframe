import { recentIds } from '../recent-chats/recent-chats';
import { useEffect, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useFileSearch, dirOf } from '@/features/files/use-file-search';
import { getGitStatus, type GitStatusFile } from '@/lib/api/git';
import { gitStatusKind, KIND_LABEL } from '@/lib/git-status-kind';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { placeKey } from '@/lib/place-key';
import { symbolKindLabel } from '@/lib/lsp/symbol-kind';
import { botChatIds, destinationRows, openChatLast, type Destinations } from './destination-rows';
import type { ParsedQuery } from './palette-modes';
import { getPaletteCommands, filterCommands } from './palette-commands';
import { useWorkspaceSymbols } from './use-workspace-symbols';

type RowType =
  'conversation' | 'session' | 'artifact' | 'bookmark' | 'project' | 'bot' | 'file' | 'command' | 'symbol' | 'change';

export interface SpotlightRow {
  type: RowType;
  /** Stable domain id (session id / path / command id / `${path}:${line}`). */
  id: string;
  testid: string;
  title: string;
  /** The part of the title that was searched for. */
  match?: string;
  sub?: string;
  custom?: SessionItem['custom'];
  sessionRef?: { workerId: string; id: string };
  preview?: { text: string; term: string; speaker: string };
  hint?: string;
  tag?: string;
  /** When it last changed. */
  at?: number;
  status?: string;
  run: () => void;
}

interface Args {
  parsed: ParsedQuery;
  port: number;
  projectId?: string;
  projectPath?: string;
  chatId?: string;
  vendorSessionId?: string;
  draftFolder: string | undefined;
  sessions: SessionItem[];
  artifacts: SpotlightRow[];
  bookmarks: SpotlightRow[];
  /** Project id → name, for a session row's `sub`. Absent entries (a no-project chat's scratch id) render no sub via `sessionProjectLabel`. */
  projectNames?: ReadonlyMap<string, string>;
  switchToThread: (id: string) => void;

  destinations: Destinations;
}

const NO_FILES: GitStatusFile[] = [];

/** Working-tree changes, fetched only while in `chg` mode. */
function useGitChanges(
  port: number,
  projectId: string | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
  enabled: boolean,
  again: number,
): { files: GitStatusFile[]; loading: boolean; failed: boolean } {
  const place = placeKey(port, projectId, chatId, draftFolder);
  const [answer, setAnswer] = useState<{ place: string; files: GitStatusFile[] | 'failed' } | null>(null);
  useEffect(() => {
    setAnswer(null);
    if (!enabled || !projectId) return;
    let cancelled = false;
    getGitStatus(port, projectId, folderScope(chatId, draftFolder))
      .then((f) => {
        if (!cancelled) setAnswer({ place, files: f });
      })
      .catch((err) => {
        console.warn('[use-spotlight-results] getGitStatus failed', err);
        if (!cancelled) setAnswer({ place, files: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [place, enabled, port, projectId, chatId, draftFolder, again]);
  const files = answer?.place === place ? answer.files : null;
  const failed = files === 'failed';
  return {
    files: failed || files === null ? NO_FILES : files,
    loading: enabled && Boolean(projectId) && files === null,
    failed,
  };
}

function commandRows(term: string, { projectId, vendorSessionId }: Args): SpotlightRow[] {
  return filterCommands(getPaletteCommands(projectId, vendorSessionId), term).map((c) => ({
    type: 'command' as const,
    id: 'command:' + c.id,
    testid: `search-palette-command-row-${c.id}`,
    title: c.label,
    hint: c.hint,
    run: c.run,
  }));
}

function symbolRows(symbols: ReturnType<typeof useWorkspaceSymbols>['symbols']): SpotlightRow[] {
  return symbols.map((s) => ({
    type: 'symbol' as const,
    id: `${s.path}:${s.line}`,
    testid: `search-palette-symbol-row-${s.path}:${s.line}`,
    title: s.name,
    sub: s.path,
    tag: symbolKindLabel(s.kind),
    run: () => emitSurfaceIntent({ type: 'open-file', path: s.path, line: s.line, character: 0 }),
  }));
}

function changeRows(changes: GitStatusFile[], term: string): SpotlightRow[] {
  const t = term.toLowerCase();
  return changes
    .filter((f) => !t || f.path.toLowerCase().includes(t))
    .map((f) => ({
      type: 'change' as const,
      id: f.path,
      testid: `search-palette-change-row-${f.path}`,
      title: f.path.split('/').pop() ?? f.path,
      sub: dirOf(f.path),
      status: KIND_LABEL[gitStatusKind(f.status)],
      run: () => emitSurfaceIntent({ type: 'open-diff', path: f.path }),
    }));
}

/** "No project" for a non-project chat, its resolved project name, or undefined (dropped from the row) for an unknown id. */
export function sessionProjectLabel(
  session: SessionItem,
  projectNames: ReadonlyMap<string, string>,
): string | undefined {
  if (session.custom.noProject) return 'No project';
  return projectNames.get(session.custom.projectId);
}

function sessionRows(args: Args): SpotlightRow[] {
  const {
    sessions,
    chatId,
    destinations,
    switchToThread,
    parsed: { mode, term },
    projectNames = new Map(),
  } = args;
  const archived = mode === 'archived';
  const recent = new Map(recentIds().map((id, i) => [id, i]));
  const rank = (s: SessionItem) => recent.get(s.remoteId ?? s.id) ?? Infinity;
  const t = term.toLowerCase();
  const bots = botChatIds(destinations.bots);
  const listed = sessions
    .filter((s) => !bots.has(s.remoteId ?? s.id) && (!archived || s.status === 'archived'))
    .filter(
      (s) =>
        (s.title ?? 'Untitled').toLowerCase().includes(t) ||
        (archived && sessionProjectLabel(s, projectNames)?.toLowerCase().includes(t)),
    )
    .sort((a, b) => (archived ? 0 : rank(a) - rank(b)) || b.custom.updatedAt - a.custom.updatedAt);
  const sorted = term || archived ? listed : openChatLast(listed, chatId);
  return sorted.slice(0, archived ? 101 : term ? 10 : 8).map((s) => {
    const id = s.remoteId ?? s.id;
    return {
      type: 'session',
      id,
      testid: 'search-palette-session-row-' + id,
      title: s.title ?? 'Untitled',
      sub: sessionProjectLabel(s, projectNames),
      tag: !archived && s.status === 'archived' ? 'Archived' : undefined,
      custom: s.custom,
      run: () => switchToThread(id),
    };
  });
}

function filesOf(files: ReturnType<typeof useFileSearch>['results'], picker: boolean): SpotlightRow[] {
  return files.map((r) => ({
    type: 'file',
    id: 'file:' + r.path,
    testid: (picker ? 'file-picker-row-' : 'search-palette-file-row-') + r.path,
    title: r.name,
    sub: dirOf(r.path),
    run: () => emitSurfaceIntent({ type: 'open-file', path: r.path, resolved: true }),
  }));
}

export function useFileResults(
  {
    port,
    projectId,
    chatId,
    draftFolder,
    parsed: { mode, term },
  }: Pick<Args, 'port' | 'projectId' | 'chatId' | 'draftFolder' | 'parsed'>,
  picker = false,
) {
  const scoped = mode === 'chg';
  const [again, setAgain] = useState(0);
  const files = useFileSearch(
    port,
    projectId,
    chatId,
    draftFolder,
    scoped || mode === 'file' ? term : '',
    scoped ? 1 : 2,
  );
  const changes = useGitChanges(port, projectId, chatId, draftFolder, scoped, again);
  const first = changeRows(changes.files, term);
  const changed = new Set(first.map((r) => r.id));
  const others = filesOf(
    (files.loading ? [] : files.results).filter((r) => !changed.has(r.path)),
    picker,
  );
  return {
    rows: [...first, ...others],
    loading: files.loading || changes.loading,
    failed: files.failed || changes.failed,
    retry: () => {
      files.retry();
      setAgain((count) => count + 1);
    },
  };
}

export function useSpotlightResults(args: Args) {
  const { mode, term } = args.parsed;
  const files = useFileResults(args);
  const symbols = useWorkspaceSymbols({ ...args, term, enabled: mode === 'sym' });
  const staticRows = (rows: SpotlightRow[]) => ({ rows, loading: false, failed: false, retry: () => {} });
  if (mode === 'cmd') return staticRows(commandRows(term, args));
  if (mode === 'sym') return { ...symbols, rows: symbolRows(symbols.symbols) };
  if (mode === 'chg') return files;
  const sessions = sessionRows(args);
  if (mode === 'archived') return { ...staticRows(sessions.slice(0, 100)), limited: sessions.length > 100 };
  const commands = term ? commandRows(term, args) : [];
  const starts = (r: SpotlightRow) => r.title.toLowerCase().startsWith(term.toLowerCase());
  const others = [
    ...sessions,
    ...args.artifacts,
    ...args.bookmarks,
    ...destinationRows(args.destinations, term),
    ...files.rows,
  ];
  return { ...files, rows: [...commands.filter(starts), ...others, ...commands.filter((r) => !starts(r))] };
}
