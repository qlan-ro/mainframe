import type { RequestPage } from './subagent-history-store';

type Refresh = (request: RequestPage) => void;
interface Watch {
  viewers: Set<Refresh>;
  timer: ReturnType<typeof setInterval>;
}

const agents = new Map<string, Watch>();

function startWatch(request: RequestPage): Watch {
  const viewers = new Set<Refresh>();
  const timer = setInterval(() => {
    let page: ReturnType<RequestPage> | undefined;
    for (const viewer of viewers) viewer(() => (page ??= request()));
  }, 2_000);
  return { viewers, timer };
}

export function watchResumedAgent(key: string, request: RequestPage, refresh: Refresh): () => void {
  const watch = agents.get(key) ?? startWatch(request);
  agents.set(key, watch);
  watch.viewers.add(refresh);
  return () => {
    if (!watch.viewers.delete(refresh) || watch.viewers.size > 0) return;
    clearInterval(watch.timer);
    agents.delete(key);
  };
}
