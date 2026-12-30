import { describe, expect, it } from 'vitest';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Worker } from '../../hooks/useWorkers';
import { projectGroups } from '../project-groups';
import type { SharedProject } from '../shared-bots/directory';
import type { Conversation } from '../worker-projects';

const chat = (projectId: string, title: string, updatedAt: number): Conversation => ({
  kind: 'session',
  chatId: `${projectId}-${title}`,
  projectId,
  title,
  status: 'idle',
  updatedAt,
});

function worker(id: string, projects: Record<string, string>): Worker {
  const listed = Object.entries(projects).map(([project, name]) => ({ id: project, name }));
  return {
    server: { id, label: id, host: `https://${id}.example`, pairedAt: 1 },
    origin: id,
    state: 'connected',
    listing: {
      projects: listed,
      bots: {},
      sessions: listed.map((p) => chat(p.id, `${id} ${p.id}`, 1)),
      hasOlder: false,
    },
  };
}

const shared = (id: string, name: string) =>
  ({ project: { id, name } as CloudProject, bots: [] }) as unknown as SharedProject;

const outline = (workers: Worker[], cloud: SharedProject[] = []) =>
  projectGroups(workers, cloud).map(({ name, rows, shared: { length } }) => ({
    name,
    chats: rows.map(({ conversation }) => conversation.title),
    ...(length ? { cloud: length } : {}),
  }));

describe('projectGroups', () => {
  it.each([
    {
      name: 'joins a project two workers name alike',
      workers: [worker('north', { a: 'Garden' }), worker('south', { b: ' garden ' })],
      groups: [{ name: 'Garden', chats: ['north a', 'south b'] }],
    },
    {
      name: 'joins one id even when a worker renamed it',
      workers: [worker('north', { a: 'Garden' }), worker('south', { a: 'Allotment' })],
      groups: [{ name: 'Garden', chats: ['north a', 'south a'] }],
    },
    {
      name: 'keeps projects apart when one worker uses the name twice',
      workers: [worker('north', { a: 'Garden', b: 'Garden' }), worker('south', { c: 'Garden' })],
      groups: [
        { name: 'Garden', chats: ['north a'] },
        { name: 'Garden', chats: ['north b'] },
        { name: 'Garden', chats: ['south c'] },
      ],
    },
  ])('$name', ({ workers, groups }) => {
    expect(outline(workers)).toEqual(groups);
  });

  it('joins a Cloud project by id only, since anyone can share a project under a familiar name', () => {
    const workers = [worker('north', { a: 'Garden' })];
    expect(outline(workers, [shared('a', 'Garden')])).toEqual([{ name: 'Garden', chats: ['north a'], cloud: 1 }]);
    expect(outline(workers, [shared('z', 'Garden')])).toEqual([
      { name: 'Garden', chats: ['north a'] },
      { name: 'Garden', chats: [], cloud: 1 },
    ]);
  });

  it('puts a joined project’s own copies under the shared one, whatever each worker calls them', () => {
    const north = worker('north', { a: 'Garden' });
    const south = worker('south', { b: 'My copy' });
    for (const { listing } of [north, south]) listing!.projects[0]!.cloudProjectId = 'z';
    expect(outline([north, south], [shared('z', 'Garden')])).toEqual([
      { name: 'Garden', chats: ['north a', 'south b'], cloud: 1 },
    ]);
  });
});
