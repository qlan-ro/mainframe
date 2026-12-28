/**
 * Scoped content search dialog, on the stock cmdk engine.
 *
 * Opened via useOverlaysStore.findInPath (set by the intent subscriber on
 * 'open-find-in-path'). The daemon's searchContent does the matching, so cmdk
 * runs with `shouldFilter={false}` and contributes the input, listbox
 * semantics and keyboard navigation. One CommandGroup per file replaces the
 * v1 hand-grouped list. Emits 'open-file' with { path, line, character } so
 * the editor reveals the exact match.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SearchContentResult } from '@qlan-ro/mainframe-types';
import { Switch } from '@/components/ui/switch';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useOverlaysStore } from '@/store/overlays';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { searchContent } from '@/lib/api/files';
import { placeKey } from '@/lib/place-key';
import { useDebounce } from '@/features/files/use-file-search';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';

type FileGroup = { file: string; results: SearchContentResult[] };

function groupByFile(results: SearchContentResult[]): FileGroup[] {
  const groups: FileGroup[] = [];
  for (const result of results) {
    const last = groups[groups.length - 1];
    if (last && last.file === result.file) last.results.push(result);
    else groups.push({ file: result.file, results: [result] });
  }
  return groups;
}

const searchKey = (query: string, includeIgnored: boolean) => JSON.stringify([query, includeIgnored]);

interface Answer {
  /** Where these results are. */
  place: string | null;
  /** The search they are for. */
  key: string | null;
  results: SearchContentResult[];
  failed: boolean;
}
const NO_ANSWER: Answer = { place: null, key: null, results: [], failed: false };

interface FindStatusProps {
  query: string;
  done: boolean;
  failed: boolean;
  onRetry: () => void;
}

/** What the list says while it has no results. */
function FindStatus({ query, done, failed, onRetry }: FindStatusProps) {
  const length = query.trim().length;
  const row = (testid: string, state: ReactNode) => (
    <div data-testid={testid} className="px-4 py-2">
      {state}
    </div>
  );
  if (length === 0) return row('find-in-path-idle-hint', <StateRow state="empty" message="Type to search" />);
  if (length === 1)
    return row('find-in-path-hint', <StateRow state="empty" message="Type at least 2 characters to search" />);
  if (!done)
    return row(
      'find-in-path-loading',
      <StateRow state="loading" message="Searching…" onRetry={onRetry} testId="find-in-path-retry" />,
    );
  if (!failed) return row('find-in-path-empty', <StateRow state="empty" message="No matches" />);
  return row(
    'find-in-path-error',
    <StateRow
      state="failed"
      message="Couldn’t search"
      reason="The worker didn’t answer"
      onRetry={onRetry}
      testId="find-in-path-retry"
    />,
  );
}

export function FindInPathModal() {
  const scope = useOverlaysStore((s) => s.findInPath);
  const setFindInPath = useOverlaysStore((s) => s.setFindInPath);

  const port = useDaemonPort();
  const { projectId, chatId, draftFolder } = useActiveIdentity();

  const [query, setQuery] = useState('');
  const [includeIgnored, setIncludeIgnored] = useState(false);
  const [selected, setSelected] = useState('');
  const [again, setAgain] = useState(0);
  const place = placeKey(port, projectId, chatId, draftFolder);
  const [latest, setAnswer] = useState<Answer>(NO_ANSWER);
  const { key: answered, results, failed } = latest.place === place ? latest : NO_ANSWER;
  const debounced = useDebounce(query, 300);

  const reqIdRef = useRef(0);

  // Reset state when scope changes (new open or close).
  // Bump reqIdRef so any in-flight searchContent cannot land after reset.
  useEffect(() => {
    if (scope == null) {
      reqIdRef.current++;
      setQuery('');
      setAnswer(NO_ANSWER);
    }
  }, [scope]);

  // Fetch results on debounced query change
  useEffect(() => {
    if (scope == null || !projectId || debounced.trim().length < 2) {
      // Invalidate any in-flight request so a late response cannot land.
      reqIdRef.current++;
      setAnswer(NO_ANSWER);
      return;
    }
    const key = searchKey(debounced, includeIgnored);
    const reqId = ++reqIdRef.current;
    searchContent(port, projectId, debounced, scope.scopePath, {
      includeIgnored: scope.scopeType === 'directory' ? includeIgnored : undefined,
      chatId,
      folder: draftFolder,
    })
      .then((r) => {
        if (reqId === reqIdRef.current) setAnswer({ place, key, results: r, failed: false });
      })
      .catch((err) => {
        if (reqId === reqIdRef.current) {
          console.warn('[find-in-path] searchContent failed', err);
          setAnswer({ place, key, results: [], failed: true });
        }
      });
  }, [place, port, projectId, chatId, draftFolder, debounced, scope, includeIgnored, again]);

  function handleSelect(result: SearchContentResult) {
    // result.line/result.column are 1-based (daemon search.ts). The
    // open-file intent's RevealTarget contract is 0-based (store/editor.ts).
    emitSurfaceIntent({
      type: 'open-file',
      path: result.file,
      resolved: true,
      line: result.line - 1,
      character: result.column - 1,
    });
    setFindInPath(null);
  }

  // Controlled selection: results land async, after cmdk's own
  // select-first-on-search tick.
  useEffect(() => {
    const keys = results.map((r) => `${r.file}:${r.line}:${r.column}`);
    if (keys.length > 0 && !keys.includes(selected)) setSelected(keys[0]!);
  }, [results, selected]);

  const done = !projectId || answered === searchKey(query, includeIgnored);

  return (
    <Dialog
      open={scope != null}
      onOpenChange={(o) => {
        if (!o) setFindInPath(null);
      }}
    >
      <DialogContent data-testid="find-in-path" showCloseButton={false} className="gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="flex-row items-center justify-between gap-3 border-b px-4 py-3">
          <DialogTitle fade className="text-sm">
            {scope?.scopeType === 'file' ? `Find in file: ${scope.scopePath}` : `Find in: ${scope?.scopePath ?? ''}`}
          </DialogTitle>
          {scope?.scopeType === 'directory' && (
            <div className="flex shrink-0 items-center gap-1.5">
              <Switch
                id="find-in-path-include-ignored"
                data-testid="find-in-path-include-ignored"
                checked={includeIgnored}
                onCheckedChange={setIncludeIgnored}
              />
              <Label htmlFor="find-in-path-include-ignored" className="text-xs text-muted-foreground">
                Include ignored
              </Label>
            </div>
          )}
        </DialogHeader>

        <Command shouldFilter={false} value={selected} onValueChange={setSelected}>
          <CommandInput
            autoFocus
            data-testid="find-in-path-input"
            value={query}
            onValueChange={setQuery}
            placeholder="Search…"
          />
          <CommandList aria-label="Search results" className="max-h-96">
            {results.length === 0 && (
              <FindStatus query={query} done={done} failed={failed} onRetry={() => setAgain((n) => n + 1)} />
            )}
            {groupByFile(results).map((group) => (
              <CommandGroup key={group.file} heading={<FadeLabel>{group.file}</FadeLabel>}>
                {group.results.map((result) => (
                  <CommandItem
                    key={`${result.file}:${result.line}:${result.column}`}
                    value={`${result.file}:${result.line}:${result.column}`}
                    data-testid={`find-in-path-result-${result.file}:${result.line}:${result.column}`}
                    onSelect={() => handleSelect(result)}
                  >
                    <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {result.line}
                    </span>
                    <FadeLabel className="font-mono">{result.text}</FadeLabel>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
