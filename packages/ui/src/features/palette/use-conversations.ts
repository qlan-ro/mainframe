import { useEffect, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { request, apiBase } from '@/lib/api/http';
import { workerApi, workerLabel } from '../projects/placement/worker-client';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { withoutTaskChats } from '../sessions/view-model/task-chats';
import { chatToSessionItem, type SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import type { SpotlightRow } from './use-spotlight-results';

interface Answer {
  hits: { id: string; snippet: string }[];
  skipped: number;
  elapsedMs: number;
}
interface Match {
  workerId: string;
  session: SessionItem;
  snippet: string;
}
interface Page {
  matches: Match[];
  notice?: string;
  done: boolean;
}

async function searchWorker(
  workerId: string,
  sessions: SessionItem[],
  query: string,
  signal: AbortSignal,
  report: (page: Page) => void,
) {
  const local = workerId === getActiveDaemon().id;
  const matches: Match[] = [];
  let skipped = 0;
  try {
    const remote = local ? null : await workerApi(workerId);
    if (remote)
      sessions = withoutTaskChats((await remote.sessions.history()).map(chatToSessionItem)).sort(
        (a, b) => b.custom.updatedAt - a.custom.updatedAt,
      );
    for (let i = 0; i < sessions.length && matches.length < 8 && !signal.aborted; i += 24) {
      const batch = sessions.slice(i, i + 24);
      const ids = batch.map((s) => s.remoteId ?? s.id);
      const answer = remote
        ? await remote.sessions.searchText(ids, query)
        : await request<Answer>('POST', apiBase() + '/api/chats/search/text', { ids, query }, signal);
      if (signal.aborted) return;
      skipped += answer.skipped;
      for (const hit of answer.hits) {
        const session = batch[ids.indexOf(hit.id)];
        if (session && matches.length < 8) matches.push({ session, workerId, snippet: hit.snippet });
      }
      if (answer.hits.length) report({ matches: [...matches], done: false });
    }
    report({
      matches,
      done: true,
      notice: skipped ? `Some sessions on ${workerLabel(workerId)} couldn’t be read.` : undefined,
    });
  } catch {
    if (!signal.aborted)
      report({ matches, done: true, notice: `Couldn’t search conversations on ${workerLabel(workerId)}.` });
  }
}

export function useConversations(term: string, sessions: SessionItem[] | undefined, revision: number) {
  const workers = useWorkerSessions((s) => s.workers);
  const [results, set] = useState<{ term: string; pages: Record<string, Page> }>({ term: '', pages: {} });
  useEffect(() => {
    if (!sessions || term.length < 2) return;
    const controller = new AbortController();
    const local = getActiveDaemon().id;
    const pages: Record<string, Page> = {};
    const run = (id: string, items: SessionItem[]) => {
      pages[id] = { matches: [], done: false };
      void searchWorker(id, items, term, controller.signal, (page) => {
        if (controller.signal.aborted) return;
        pages[id] = page;
        set({ term, pages: { ...pages } });
      });
    };
    const timer = setTimeout(() => {
      run(
        local,
        [...sessions].sort((a, b) => b.custom.updatedAt - a.custom.updatedAt),
      );
      for (const [id, worker] of Object.entries(workers)) {
        if (id === local) continue;
        if (!worker.online) pages[id] = { matches: [], done: true, notice: workerLabel(id) + ' is offline.' };
        else run(id, worker.items);
      }
      set({ term, pages: { ...pages } });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, sessions, revision, workers]);
  const pages = term === results.term && sessions ? Object.values(results.pages) : [];
  return {
    matches: pages.flatMap((p) => p.matches),
    notices: pages.flatMap((p) => (p.notice ? [p.notice] : [])),
    busy: pages.some((p) => !p.done),
  };
}

export function conversationRows(
  matches: Match[],
  term: string,
  projects: Map<string, string>,
  open: (worker: string, id: string, term: string) => void,
): SpotlightRow[] {
  return matches.map(({ session, workerId, snippet }) => {
    const id = session.remoteId ?? session.id;
    return {
      type: 'conversation',
      id: `conversation:${workerId}:${id}`,
      testid: `search-palette-conversation-row-${workerId}-${id}`,
      title: session.title ?? 'Untitled',
      preview: { term, text: snippet },
      custom: session.custom,
      sub: workerId === getActiveDaemon().id ? projects.get(session.custom.projectId) : workerLabel(workerId),
      tag: session.status === 'archived' ? 'Archived' : undefined,
      run: () => open(workerId, id, term),
    };
  });
}
