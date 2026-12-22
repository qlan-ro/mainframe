import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import type { CloudProject, CloudRequest, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
export const ownerProject: CloudProject = {
  id: 'proj-northwind',
  name: 'Northwind',
  membershipId: 'mem-james',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};

export const memberProject: CloudProject = {
  id: 'proj-northwind',
  name: 'Northwind',
  membershipId: 'mem-olivia',
  role: 'member',
  coordinatorName: null,
  coordinatorRevision: 0,
};

export const designerBot: ProjectBot = {
  id: 'bot-designer-1',
  name: 'Designer',
  coordinator: false,
  instructions: 'Review layout hierarchy and contrast.',
  skills: ['design-critique', 'accessibility'],
  delegation: 'ask',
  adapterId: 'claude',
  model: 'claude-sonnet-4-5',
  chatId: 'chat-james-private-1',
  shared: false,
  memory: '',
  removedAt: null,
};

const coordinatorBot: ProjectBot = {
  id: 'bot-coord-1',
  name: 'Atlas',
  coordinator: true,
  instructions: 'Coordinate work.',
  skills: [],
  delegation: 'ask',
  adapterId: 'claude',
  model: null,
  chatId: 'chat-home-1',
  shared: false,
  memory: '',
  removedAt: null,
};

export const directory: BotDirectory = {
  revision: 2,
  projectInstructions: 'Shared project rule',
  myInstructions: 'James private preference',
  bots: [coordinatorBot, designerBot],
};

export function createTemplateTransport(initial: CloudBotTemplate[] = []) {
  const store = new Map(initial.map((t) => [t.id, { ...t }]));
  const requests: CloudRequest[] = [];
  let seq = initial.length;

  const transport: CloudTransport = async (req) => {
    requests.push(req);
    const listMatch = req.path.match(/^\/v1\/projects\/([^/]+)\/bot-templates$/);
    if (listMatch && req.method === 'GET') {
      return { status: 200, body: { data: [...store.values()] } };
    }
    if (listMatch && req.method === 'POST') {
      const body = req.body as Record<string, unknown>;
      const id = `tpl-${++seq}`;
      const created: CloudBotTemplate = {
        id,
        projectId: decodeURIComponent(listMatch[1] ?? ''),
        name: String(body.name),
        instructions: String(body.instructions ?? ''),
        skills: Array.isArray(body.skills) ? (body.skills as string[]) : [],
        adapterId: (body.adapterId as string | null) ?? null,
        model: (body.model as string | null) ?? null,
        delegation: body.delegation === 'manual' ? 'manual' : 'ask',
        revision: 1,
        authorId: 'mem-james',
        updatedBy: 'mem-james',
        createdAt: '2026-12-19T00:00:00Z',
        updatedAt: '2026-12-19T00:00:00Z',
      };
      store.set(id, created);
      return { status: 200, body: { data: created } };
    }
    const itemMatch = req.path.match(/^\/v1\/projects\/([^/]+)\/bot-templates\/([^/]+)$/);
    if (itemMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(itemMatch[2] ?? '');
      const existing = store.get(id);
      if (!existing) return { status: 404, body: { error: 'Not found', code: 'template_not_found' } };
      const body = req.body as Record<string, unknown>;
      if (body.revision !== existing.revision) {
        return {
          status: 409,
          body: { error: 'This bot template changed. Reload it and try again.', code: 'stale_revision' },
        };
      }
      const updated: CloudBotTemplate = {
        ...existing,
        name: String(body.name),
        instructions: String(body.instructions ?? ''),
        skills: Array.isArray(body.skills) ? (body.skills as string[]) : [],
        adapterId: (body.adapterId as string | null) ?? null,
        model: (body.model as string | null) ?? null,
        delegation: body.delegation === 'manual' ? 'manual' : 'ask',
        revision: existing.revision + 1,
        updatedAt: '2026-12-19T01:00:00Z',
      };
      store.set(id, updated);
      return { status: 200, body: { data: updated } };
    }
    return { status: 404, body: { error: 'Not found', code: 'not_found' } };
  };

  return { transport, requests, store };
}
