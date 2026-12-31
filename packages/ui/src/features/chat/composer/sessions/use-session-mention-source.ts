'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNamedSessions } from '@/features/projects/placed-name';
import { useSessionHistory } from '@/features/sessions/runtime/use-session-history';
import { useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import type { TranscriptResolution } from '@qlan-ro/mainframe-types';
import type { TriggerItem } from '@/components/trigger-engine/types';
import { listedThreadItemsToSessionItems } from '@/features/sessions/view-model/task-chats';
import { resolveSessionTranscripts } from '@/lib/api/session-transcripts';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useProjectsStore } from '@/store/projects';
import { buildSessionMentionItems, sessionResolutionCandidates } from './build-session-mention-items';

export interface SessionMentionSource {
  items: TriggerItem[];
  pathByChatId: ReadonlyMap<string, string>;
  refresh: () => void;
}

const NO_RESOLUTIONS: ReadonlyMap<string, TranscriptResolution> = new Map();
const NO_IDS: string[] = [];

export function useSessionMentionSource(args: {
  port: number | null;
  projectId: string | null;
  activeChatId: string | null;
}): SessionMentionSource {
  const { port, projectId, activeChatId } = args;
  const threadItems = useThreadItems();
  const [opened, setOpened] = useState(0);
  const more = useSessionListLoadState((s) => s.more);
  const history = useSessionHistory(port, opened > 0 && more, opened);
  const sessions = useNamedSessions(
    useMemo(
      () => history?.filter((s) => s.status === 'regular') ?? listedThreadItemsToSessionItems(threadItems),
      [threadItems, history],
    ),
  );
  const projects = useProjectsStore((s) => s.projects);
  const projectNames = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);

  // Stable IDs avoid another lookup when the thread list changes but the candidates stay the same.
  const candidateKey = useMemo(
    () =>
      sessionResolutionCandidates({ sessions, activeChatId })
        .map((c) => c.chatId)
        .join(','),
    [sessions, activeChatId],
  );
  const candidateIds = useMemo(() => (candidateKey === '' ? NO_IDS : candidateKey.split(',')), [candidateKey]);

  const resolutions = useTranscriptResolutions(port, candidateIds, opened);
  const openPicker = useCallback(() => setOpened((n) => n + 1), []);
  return useMemo(() => {
    const { items, pathByChatId } = buildSessionMentionItems({
      sessions,
      projectId,
      activeChatId,
      resolutions,
      projectNames,
    });
    return { items, pathByChatId, refresh: openPicker };
  }, [sessions, projectId, activeChatId, resolutions, projectNames, openPicker]);
}

function useTranscriptResolutions(port: number | null, candidateIds: string[], opened: number) {
  const [resolutions, setResolutions] = useState<ReadonlyMap<string, TranscriptResolution>>(NO_RESOLUTIONS);
  const requestToken = useRef(0);

  const refresh = useCallback(() => {
    if (port == null || candidateIds.length === 0) return;
    const token = (requestToken.current += 1);
    resolveSessionTranscripts(port, candidateIds).then(
      (list) => {
        if (token !== requestToken.current) return; // a newer request already answered
        setResolutions(new Map(list.map((r) => [r.chatId, r])));
      },
      (err: unknown) => {
        console.warn('[session-mentions] transcript resolution failed', err);
      },
    );
  }, [port, candidateIds]);

  const ready = useAfterFirstPaint() || opened > 0;
  useEffect(() => {
    if (!ready) return;
    refresh();
  }, [ready, refresh, opened]);

  return resolutions;
}
