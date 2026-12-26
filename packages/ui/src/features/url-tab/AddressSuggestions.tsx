import { Button } from '@/components/ui/button';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useSandboxStore } from '@/store/sandbox';
import { useLayoutStore } from '@/store/layout';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

const recent = new Map<string, string[]>();
function historyKey(project?: string) {
  return JSON.stringify([getActiveDaemon().id, project, useActiveBasesStore.getState().scopeKey]);
}

export function rememberAddress(project: string | undefined, value: string) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) return;
  const key = historyKey(project);
  recent.set(key, [value, ...(recent.get(key) ?? []).filter((address) => address !== value)].slice(0, 6));
}

export function AddressSuggestions({ project, onOpen }: { project?: string; onOpen: (url: string) => void }) {
  const scope = useActiveBasesStore((s) => s.scopeKey);
  const live = useSandboxStore((s) => (scope ? s.processStatuses[scope] : undefined));
  const run = useLayoutStore((s) => s.run);
  const servers =
    run?.panes
      .flatMap((pane) => pane.tabs)
      .filter((t) => t.scopeKey === scope && t.config && t.port && live?.[t.config] === 'running') ?? [];
  const history = recent.get(historyKey(project)) ?? [];
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      {servers.map((tab) => (
        <Button
          variant="ghost"
          size="sm"
          key={tab.id}
          data-testid={'url-server-' + tab.id}
          onClick={() => onOpen('http://localhost:' + tab.port + '/')}
        >
          <span className="truncate">{tab.config}</span>
          <span className="text-muted-foreground">localhost:{tab.port}</span>
        </Button>
      ))}
      {history.map((url, i) => (
        <Button variant="ghost" size="sm" key={url} data-testid={'url-recent-' + i} onClick={() => onOpen(url)}>
          <span className="truncate">{url}</span>
        </Button>
      ))}
    </div>
  );
}
