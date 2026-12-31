import { useEffect, useState } from 'react';
import { agentName } from '@/features/chat/composer/sessions/build-session-mention-items';
import type { useSessionName } from '../projects/placed-name';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { request, apiBase } from '@/lib/api/http';
import { workerApi, workerLabel } from '../projects/placement/worker-client';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { withoutTaskChats } from '../sessions/view-model/task-chats';
import { chatToSessionItem, type SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import type { SpotlightRow } from './use-spotlight-results';

interface Answer {
  hits: { id: string; snippet: string; role: 'user' | 'assistant' }[];
  skipped: number;
  elapsedMs: number;
}
interface Match {
  workerId: string;
  session: SessionItem;
  snippet: string;
  role: 'user' | 'assistant';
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
      sessions = withoutTaskChats((await remote.sessions.history(signal)).map(chatToSessionItem)).sort(
        (a, b) => b.custom.updatedAt - a.custom.updatedAt,
      );
    for (let i = 0; i < sessions.length && matches.length < 8 && !signal.aborted; i += 24) {
      const batch = sessions.slice(i, i + 24);
      const ids = batch.map((s) => s.remoteId ?? s.id);
      const answer = remote
        ? await remote.sessions.searchText(ids, query, signal)
        : await request<Answer>('POST', apiBase() + '/api/chats/search/text', { ids, query }, signal);
      if (signal.aborted) return;
      skipped += answer.skipped;
      for (const hit of answer.hits) {
        const session = batch[ids.indexOf(hit.id)];
        if (session && matches.length < 8) matches.push({ session, workerId, snippet: hit.snippet, role: hit.role });
      }
      if (answer.hits.length) report({ matches: [...matches], done: false });
    }
    report({
      matches,
      done: true,
      notice: skipped ? `Some sessions on ${workerLabel(workerId)} couldn’t be read.` : undefined,
    });
  } catch {
    if (!signal.aborted) report({ matches, done: true, notice: `${workerLabel(workerId)} didn’t answer.` });
  }
}

export function useConversations(term: string, sessions: SessionItem[] | undefined, revision: number) {
  const workers = useWorkerSessions((s) =>
    JSON.stringify(
      Object.keys(s.workers)
        .sort()
        .map((id) => [id, s.workers[id]?.online]),
    ),
  );
  const [results, set] = useState<{ term: string; pages: Record<string, Page> }>({ term: '', pages: {} });
  useEffect(() => {
    if (!sessions || term.length < 2) return;
    const controller = new AbortController();
    const local = getActiveDaemon().id;
    const pages: Record<string, Page> = {};
    const publish = () => {
      set((old) => {
        if (old.term !== term) return { term, pages: { ...pages } };
        const next = { ...pages };
        for (const [key, page] of Object.entries(next)) {
          if (!page.done && !page.matches.length) next[key] = { ...page, matches: old.pages[key]?.matches ?? [] };
        }
        return { term, pages: next };
      });
    };
    const run = (id: string, items: SessionItem[]) => {
      pages[id] = { matches: [], done: false };
      void searchWorker(id, items, term, controller.signal, (page) => {
        if (controller.signal.aborted) return;
        pages[id] = page;
        publish();
      });
    };
    const timer = setTimeout(() => {
      run(
        local,
        [...sessions].sort((a, b) => b.custom.updatedAt - a.custom.updatedAt),
      );
      for (const [id, online] of JSON.parse(workers) as [string, boolean][]) {
        if (id === local) continue;
        if (!online) pages[id] = { matches: [], done: true, notice: workerLabel(id) + ' is offline.' };
        else run(id, []);
      }
      publish();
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

interface Names {
  term: string;
  projects: ReadonlyMap<string, string>;
  /** Names a session of another worker, whose row says the worker in place of the project. */
  nameOf: ReturnType<typeof useSessionName>;
}

export function conversationRows(
  matches: Match[],
  { term, projects, nameOf }: Names,
  open: (worker: string, id: string, term: string) => void,
): SpotlightRow[] {
  return matches.map(({ session, workerId, snippet, role }) => {
    const id = session.remoteId ?? session.id;
    const here = workerId === getActiveDaemon().id;
    return {
      type: 'conversation',
      id: `conversation:${workerId}:${id}`,
      testid: `search-palette-conversation-row-${workerId}-${id}`,
      title: (here ? session.title : nameOf(session, workerId)) ?? 'Untitled',
      preview: {
        term,
        text: snippet,
        speaker: role === 'user' ? 'You' : agentName(session.custom.adapterId),
      },
      custom: session.custom,
      sessionRef: { workerId, id },
      sub: here ? projects.get(session.custom.projectId) : workerLabel(workerId),
      tag: session.status === 'archived' ? 'Archived' : undefined,
      run: () => open(workerId, id, term),
    };
  });
}
