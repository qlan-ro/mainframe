import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { cloudRequester, type CloudTransport } from './cloud';

export type CloudBotDelegation = 'ask' | 'manual';

export interface CloudBotTemplatePayload {
  name: string;
  instructions: string;
  skills: string[];
  adapterId: string | null;
  model: string | null;
  delegation: CloudBotDelegation;
}

export interface CloudBotTemplate extends CloudBotTemplatePayload {
  id: string;
  projectId: string;
  revision: number;
  authorId: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublishBotTemplateInput extends CloudBotTemplatePayload {
  confirmed: true;
  requestId: string;
}

export interface ReplaceBotTemplateInput extends CloudBotTemplatePayload {
  confirmed: true;
  revision: number;
}

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

function normalizeSkills(skills: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of skills) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function normalizeOptional(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeDelegation(value: string): CloudBotDelegation {
  if (value === 'ask' || value === 'manual') return value;
  throw new Error('Delegation mode must be ask or manual.');
}

function pickTemplateFields(input: CloudBotTemplatePayload): CloudBotTemplatePayload {
  return {
    name: input.name.trim(),
    instructions: input.instructions,
    skills: normalizeSkills(input.skills),
    adapterId: normalizeOptional(input.adapterId),
    model: normalizeOptional(input.model),
    delegation: normalizeDelegation(input.delegation),
  };
}

export function extractTemplateFromBot(
  bot: Pick<ProjectBot, 'name' | 'instructions' | 'skills' | 'adapterId' | 'model' | 'delegation'>,
): CloudBotTemplatePayload {
  return pickTemplateFields({
    name: bot.name,
    instructions: bot.instructions,
    skills: bot.skills,
    adapterId: bot.adapterId,
    model: bot.model,
    delegation: bot.delegation,
  });
}

function publishBody(input: PublishBotTemplateInput) {
  if (input.confirmed !== true) throw new Error('Confirm sharing before publishing this bot template.');
  return { ...pickTemplateFields(input), requestId: input.requestId };
}

function replaceBody(input: ReplaceBotTemplateInput) {
  if (input.confirmed !== true) throw new Error('Confirm sharing before replacing this bot template.');
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) throw new Error('Invalid template revision.');
  return { ...pickTemplateFields(input), revision: input.revision };
}

export function createCloudTemplatesApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${key(projectId)}/bot-templates`;
  const item = (id: string) => `${base}/${key(id)}`;
  return {
    list: () => request<CloudBotTemplate[]>(base),
    get: (templateId: string) => request<CloudBotTemplate>(item(templateId)),
    publish: (input: PublishBotTemplateInput) => request<CloudBotTemplate>(base, 'POST', publishBody(input)),
    replace: (templateId: string, input: ReplaceBotTemplateInput) =>
      request<CloudBotTemplate>(item(templateId), 'PATCH', replaceBody(input)),
  };
}

export type CloudTemplatesApi = ReturnType<typeof createCloudTemplatesApi>;
