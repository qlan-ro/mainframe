import { useEffect, useMemo, useState } from 'react';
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

export type RowType = 'session' | 'project' | 'bot' | 'file' | 'command' | 'symbol' | 'change';

export interface SpotlightRow {
  type: RowType;
  /** Stable domain id (session id / path / command id / `${path}:${line}`). */
  id: string;
  testid: string;
  title: string;
  sub?: string;
  hint?: string;
  tag?: string;
  status?: string;
  run: () => void;
}

interface Args {
  parsed: ParsedQuery;
  port: number;
  projectId?: string;
  projectPath?: string;
  chatId?: string;
  draftFolder: string | undefined;
  sessions: SessionItem[];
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
  }, [place, enabled, port, projectId, chatId, draftFolder]);
  const files = answer?.place === place ? answer.files : null;
  const failed = files === 'failed';
  return {
    files: failed || files === null ? NO_FILES : files,
    loading: enabled && Boolean(projectId) && files === null,
    failed,
  };
}

function commandRows(term: string, projectId?: string, vendorId?: string): SpotlightRow[] {
  return filterCommands(getPaletteCommands(projectId, vendorId), term).map((c) => ({
    type: 'command' as const,
    id: c.id,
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
function sessionProjectLabel(session: SessionItem, projectNames: ReadonlyMap<string, string>): string | undefined {
  if (session.custom.noProject) return 'No project';
  return projectNames.get(session.custom.projectId);
}

function fileModeRows(
  sessions: SessionItem[],
  projectNames: ReadonlyMap<string, string>,
  files: ReturnType<typeof useFileSearch>['results'],
  term: string,
  switchToThread: (id: string) => void,
  destinations: Destinations,
  chatId: string | undefined,
): SpotlightRow[] {
  const t = term.toLowerCase();
  const cap = term ? 10 : 5;
  const ofBots = botChatIds(destinations.bots);
  const listed = sessions.filter((s) => !ofBots.has(s.remoteId ?? s.id));
  const sessionRows: SpotlightRow[] = (term ? listed : openChatLast(listed, chatId))
    .filter((s) => (s.title ?? 'Untitled').toLowerCase().includes(t))
    .slice(0, cap)
    .map((s) => {
      const targetId = s.remoteId ?? s.id;
      return {
        type: 'session' as const,
        id: targetId,
        testid: `search-palette-session-row-${targetId}`,
        title: s.title ?? 'Untitled',
        sub: sessionProjectLabel(s, projectNames),
        run: () => switchToThread(targetId),
      };
    });
  const fileRows: SpotlightRow[] = files.map((r) => ({
    type: 'file' as const,
    id: r.path,
    testid: `search-palette-file-row-${r.path}`,
    title: r.name,
    sub: dirOf(r.path),
    run: () => emitSurfaceIntent({ type: 'open-file', path: r.path, resolved: true }),
  }));
  const elsewhere = destinationRows(destinations, term);
  return term ? [...elsewhere, ...sessionRows, ...fileRows] : [...sessionRows, ...elsewhere];
}

export function useSpotlightResults({
  parsed,
  port,
  projectId,
  projectPath,
  chatId,
  draftFolder,
  sessions,
  projectNames = new Map(),
  switchToThread,
  destinations,
}: Args): {
  rows: SpotlightRow[];
  loading: boolean;
  failed: boolean;
} {
  const { mode, term } = parsed;

  // All data hooks are called unconditionally; fetching is gated by mode/enabled.
  const fileSearch = useFileSearch(port, projectId, chatId, draftFolder, mode === 'file' ? term : '');
  const symbolSearch = useWorkspaceSymbols({
    port,
    projectId,
    projectPath,
    chatId,
    draftFolder,
    term,
    enabled: mode === 'sym',
  });
  const changeSearch = useGitChanges(port, projectId, chatId, draftFolder, mode === 'chg');
  const changes = changeSearch.files;

  const rows = useMemo<SpotlightRow[]>(() => {
    if (mode === 'cmd') {
      const current = sessions.find((s) => (s.remoteId ?? s.id) === chatId);
      return commandRows(term, projectId, current?.custom.vendorSessionId);
    }
    if (mode === 'sym') return symbolRows(symbolSearch.symbols);
    if (mode === 'chg') return changeRows(changes, term);
    return fileModeRows(sessions, projectNames, fileSearch.results, term, switchToThread, destinations, chatId);
  }, [
    mode,
    term,
    projectId,
    sessions,
    projectNames,
    fileSearch.results,
    symbolSearch.symbols,
    changes,
    switchToThread,
    destinations,
    chatId,
  ]);

  const search = { file: fileSearch, sym: symbolSearch, chg: changeSearch, cmd: null }[mode];
  return { rows, loading: search?.loading ?? false, failed: search?.failed ?? false };
}
