/** What a review refuses, and what it warns about before anything is copied. Pure. */
import { MAX_MOVE_BYTES } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';

export interface Problem {
  title: string;
  detail: string;
}

type Git = MoveReview['git'];

const MB = 1024 * 1024;
const LIMIT = `The limit is ${MAX_MOVE_BYTES / MB} MB.`;
const PUSH = 'Commit and push the branch, then hand off again.';

export function sizeText(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${Math.ceil(bytes / MB)} MB`;
}

/** ASSUMED CONTRACT (worker package C1): the `code` a review refusal carries. Other refusals show the worker's words. */
const REFUSALS: Record<string, Problem> = {
  move_too_large: { title: 'The changes are too large', detail: `${LIMIT} ${PUSH}` },
  move_lfs: {
    title: 'This project uses Git LFS',
    detail: 'Chats in projects with LFS files can’t be handed off yet.',
  },
  move_submodule: {
    title: 'A submodule changed',
    detail: `Submodule changes can’t be handed off. ${PUSH}`,
  },
  move_symlink: {
    title: 'A symbolic link changed',
    detail: `Changed links can’t be handed off. ${PUSH}`,
  },
};

export function describeProblem(error: unknown): Problem {
  const known = error instanceof ApiRequestError && error.code ? REFUSALS[error.code] : undefined;
  if (known) return known;
  const message = error instanceof Error ? error.message : '';
  return { title: message || 'Something went wrong. Try again.', detail: '' };
}

export function sizeProblem(git: Git): Problem | undefined {
  if (git.payloadBytes <= MAX_MOVE_BYTES) return undefined;
  return { title: `The changes are ${sizeText(git.payloadBytes)}`, detail: `${LIMIT} ${PUSH}` };
}

const TEMPLATE = /\.(example|sample|template|dist)$/i;
const isEnvFile = (path: string) => {
  const name = path.split('/').pop() ?? '';
  return /^\.env(rc$|\.|$)/i.test(name) && !TEMPLATE.test(name);
};

/** Environment files Git doesn't ignore, which would travel with the changes. */
export function secretFiles(git: Git): string[] {
  const changes = [...git.staged.items, ...git.unstaged.items].filter((change) => change.kind !== 'deleted');
  return [...new Set(changes.map((change) => change.path).filter(isEnvFile))];
}

/** Some files are only counted, so the list can't rule out a secret among them. */
export const isPartial = (git: Git) => [git.staged, git.unstaged].some((list) => list.items.length < list.total);
