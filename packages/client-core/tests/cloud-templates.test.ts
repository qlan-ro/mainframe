import { describe, expect, it } from 'vitest';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { CloudError, type CloudRequest } from '../src/api/cloud';
import {
  createCloudTemplatesApi,
  extractTemplateFromBot,
  type CloudBotTemplate,
  type PublishBotTemplateInput,
} from '../src/api/cloud-templates';

const sampleTemplate: CloudBotTemplate = {
  id: 'tpl-1',
  projectId: 'proj-northwind',
  name: 'Designer',
  instructions: 'Review layout hierarchy.',
  skills: ['design-critique', 'accessibility'],
  adapterId: 'claude',
  model: 'claude-sonnet-4-5',
  delegation: 'ask',
  revision: 1,
  authorId: 'mem-james',
  updatedBy: 'mem-james',
  createdAt: '2026-12-19T00:00:00Z',
  updatedAt: '2026-12-19T00:00:00Z',
};

describe('cloud-templates API', () => {
  it('strips private bot fields and only sends allowed template fields on publish', async () => {
    const requests: CloudRequest[] = [];
    const api = createCloudTemplatesApi(async (request) => {
      requests.push(request);
      return { status: 200, body: { data: sampleTemplate } };
    }, 'proj-northwind');

    const fullBot: ProjectBot & { myInstructions: string; path: string } = {
      id: 'bot-local-1',
      projectId: 'p',
      name: '  Designer  ',
      coordinator: false,
      face: 'pip',
      instructions: 'Review layout hierarchy.',
      skills: ['design-critique', ' accessibility ', 'design-critique', ''],
      delegation: 'ask',
      adapterId: 'claude',
      model: 'claude-sonnet-4-5',
      chatId: 'chat-private-99',
      shared: false,
      memory: 'secret memory',
      removedAt: null,
      myInstructions: 'personal pref',
      path: '/Users/james/private',
    };

    const payload = extractTemplateFromBot(fullBot);
    const created = await api.publish({ ...payload, confirmed: true, requestId: 'req-1' });
    expect(created).toEqual(sampleTemplate);
    expect(requests).toEqual([
      {
        path: '/v1/projects/proj-northwind/bot-templates',
        method: 'POST',
        body: {
          name: 'Designer',
          instructions: 'Review layout hierarchy.',
          skills: ['design-critique', 'accessibility'],
          adapterId: 'claude',
          model: 'claude-sonnet-4-5',
          delegation: 'ask',
          requestId: 'req-1',
        },
      },
    ]);
  });

  it('requires explicit confirmation before publishing or replacing', async () => {
    const requests: CloudRequest[] = [];
    const api = createCloudTemplatesApi(async (request) => {
      requests.push(request);
      return { status: 200, body: { data: sampleTemplate } };
    }, 'proj-northwind');

    const unconfirmed = {
      name: 'Designer',
      instructions: '',
      skills: [],
      adapterId: null,
      model: null,
      delegation: 'ask',
      confirmed: false,
      requestId: 'req-2',
    } as unknown as PublishBotTemplateInput;

    expect(() => api.publish(unconfirmed)).toThrow(/Confirm sharing/);
    expect(requests).toHaveLength(0);
  });

  it('sends optimistic revision on replace and preserves 409 stale_revision conflicts', async () => {
    const requests: CloudRequest[] = [];
    const api = createCloudTemplatesApi(async (request) => {
      requests.push(request);
      return { status: 409, body: { error: 'Changed', code: 'stale_revision' } };
    }, 'proj-northwind');

    const op = api.replace('tpl-1', {
      confirmed: true,
      revision: 2,
      name: 'Designer',
      instructions: 'Updated',
      skills: ['accessibility'],
      adapterId: null,
      model: null,
      delegation: 'manual',
    });

    await expect(op).rejects.toBeInstanceOf(CloudError);
    await expect(op).rejects.toMatchObject({ status: 409, code: 'stale_revision' });
    expect(requests).toEqual([
      {
        path: '/v1/projects/proj-northwind/bot-templates/tpl-1',
        method: 'PATCH',
        body: {
          name: 'Designer',
          instructions: 'Updated',
          skills: ['accessibility'],
          adapterId: null,
          model: null,
          delegation: 'manual',
          revision: 2,
        },
      },
    ]);
  });
});
