import { utf8Bytes } from '@qlan-ro/mainframe-client-core';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { projectAccess } from '../cloud/workspace';
import { rememberKnowledge } from '../cloud/project-knowledge';
import { notesOwner } from '../cloud/account';

const prefix = /^save to project knowledge:/i;
export const KNOWLEDGE_LIMIT = 500;
export function isKnowledgeCommand(text: string) {
  return prefix.test(text);
}
const attempts = new Map<string, { text: string; id: string; busy: boolean }>();

const localKey = (id: string, accountId = notesOwner()) =>
  'mf:local-knowledge:' + JSON.stringify([accountId, getActiveDaemon().id, id]);

export function readLocalKnowledge(id: string, accountId = notesOwner()): string[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(localKey(id, accountId)) ?? '[]');
    return Array.isArray(rows) ? rows.filter((row) => typeof row === 'string') : [];
  } catch {
    return [];
  }
}

const NOTE_GONE = 'This note was removed or changed. Check the latest notes.';

export function saveLocal(id: string, text: string, previous?: string) {
  if (getActiveDaemon().kind !== 'local') throw new Error('Open the local project on its worker to save this note.');
  const rows = readLocalKnowledge(id);
  if (previous !== undefined) {
    const index = rows.indexOf(previous);
    if (index < 0) throw new Error(NOTE_GONE);
    if (rows.includes(text)) throw new Error('Another note already says this.');
    rows[index] = text;
  } else {
    if (rows.includes(text)) return;
    rows.push(text);
  }
  if (rows.length > 100 || utf8Bytes(rows.join('')) > TURN_CONTEXT_LIMITS.projectKnowledge)
    throw new Error('Project knowledge is full.');
  localStorage.setItem(localKey(id), JSON.stringify(rows));
}

export function removeLocalKnowledge(id: string, text: string) {
  const rows = readLocalKnowledge(id);
  if (!rows.includes(text)) throw new Error(NOTE_GONE);
  localStorage.setItem(localKey(id), JSON.stringify(rows.filter((row) => row !== text)));
}

/** This person's notes for a project they are about to share, those kept while signed out included. */
export const ownNotes = (id: string) => [...new Set([...readLocalKnowledge(id), ...readLocalKnowledge(id, null)])];

/** A shared project is read signed in, so notes kept while signed out would stop applying. */
export function keepOwnNotes(id: string) {
  localStorage.setItem(localKey(id), JSON.stringify(ownNotes(id)));
}

/** Saves for everyone in a shared project, or on this Mac otherwise. A retry of the same text is saved once. */
export async function saveKnowledge(id: string, text: string) {
  const access = projectAccess(id);
  if (access === undefined) throw new Error('Wait for Mainframe Cloud to reconnect before saving.');
  if (!access) {
    saveLocal(id, text);
    return 'Saved to this project on this Mac';
  }
  const { account, project } = access;
  const key = JSON.stringify([project.membershipId, id]);
  const last = attempts.get(key);
  if (last?.busy) return;
  const attempt = { text, id: last?.text === text ? last.id : crypto.randomUUID(), busy: true };
  attempts.set(key, attempt);
  try {
    const data = await createCloudKnowledgeApi(account.transport, project.id).add({ text, requestId: attempt.id });
    attempts.delete(key);
    if (projectAccess(id)?.project.membershipId !== project.membershipId) return;
    rememberKnowledge(access, data);
    return 'Saved to shared project knowledge';
  } catch (e) {
    attempt.busy = false;
    if (account.signal.aborted) attempts.delete(key);
    throw e;
  }
}

export async function saveKnowledgeCommand(
  projectId: string | undefined,
  raw: string,
  plain: boolean,
  onSuccess: () => void,
) {
  const text = raw.replace(prefix, '').trim();
  if (!plain || !text || /[\r\n]/.test(raw) || Array.from(text).length > KNOWLEDGE_LIMIT) {
    mfToast.error('Send one line of up to 500 characters without files, quotes or references.');
    return;
  }
  if (!projectId) {
    mfToast.error('Open a project chat to save project knowledge.');
    return;
  }
  try {
    const message = await saveKnowledge(projectId, text);
    if (!message) return;
    onSuccess();
    mfToast.success(message);
  } catch (error) {
    mfToast.error('Couldn’t save project knowledge', {
      description: error instanceof Error ? error.message : undefined,
    });
  }
}
