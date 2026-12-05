import { Profiler, useState } from 'react';
import { File, Paths } from 'expo-file-system';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import SessionsScreen from '../(tabs)/sessions';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { routeEvent } from '../../lib/event-router';
import { sessionsBenchEnabled, sessionsProbe } from '../../gallery/sessions-probe';

const createdAt = '2026-01-01T00:00:00.000Z';
const project: Project = {
  id: 'inventory',
  name: 'Fictional inventory',
  path: '/fictional',
  createdAt,
  lastOpenedAt: createdAt,
};
const makeChats = () =>
  Array.from({ length: 300 }, (_, i): Chat => ({
    id: `inventory-${i}`,
    projectId: project.id,
    adapterId: 'claude',
    title: `Inventory review ${i + 1}`,
    status: 'active',
    createdAt,
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    lastContextTokensInput: 0,
    temporary: false,
    noProject: false,

    displayStatus: i < 2 ? 'working' : 'idle',
    updatedAt: new Date(Date.now() - i * 60_000).toISOString(),
  }));

let actualDurationMs: number | null = null;

export default function SessionsBenchRoute() {
  return sessionsBenchEnabled ? <SessionsBench /> : null;
}

function SessionsBench() {
  useState(() => {
    const chats = makeChats();
    useProjectsStore.getState().setProjects([project]);
    useChatsStore.getState().setChats(chats);
    const start = performance.now();
    const runId = String(Date.now());
    sessionsProbe.layout = () => {
      sessionsProbe.layout = undefined;
      const firstRowLayoutMs = performance.now() - start;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const firstRowFrameMs = performance.now() - start;
          const updates: { handlerMs: number; commitMs: number; actualDurationMs: number | null }[] = [];
          const send = () => {
            const chat = { ...chats[0], title: `Updated inventory ${updates.length}` };
            actualDurationMs = null;
            const before = performance.now();
            let handlerMs = 0;
            sessionsProbe.commit = () => {
              sessionsProbe.commit = undefined;
              const commitMs = performance.now() - before;
              requestAnimationFrame(() => {
                updates.push({ handlerMs, commitMs, actualDurationMs });
                if (updates.length < 20) send();
                else
                  new File(Paths.document, 'sessions-baseline.json').write(
                    JSON.stringify({ runId, firstRowLayoutMs, firstRowFrameMs, updates }),
                  );
              });
            };
            routeEvent({ type: 'chat.updated', chat });
            handlerMs = performance.now() - before;
          };
          requestAnimationFrame(send);
        }),
      );
    };
  });
  return (
    <Profiler
      id="Sessions"
      onRender={(_, phase, duration) => {
        if (phase !== 'mount' && actualDurationMs === null) actualDurationMs = duration;
      }}
    >
      <SessionsScreen />
    </Profiler>
  );
}
