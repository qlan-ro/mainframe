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
const PUSH = 'Commit and push the branch, then try again.';

export function sizeText(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${Math.ceil(bytes / MB)} MB`;
}

/** By the `code` of a worker's refusal. Any other refusal shows the worker's words. */
const REFUSALS: Record<string, Problem> = {
  move_too_large: { title: 'The changes are too large', detail: `${LIMIT} ${PUSH}` },
  move_lfs: {
    title: 'This project uses Git LFS',
    detail: 'Sessions in projects with LFS files can’t be handed off yet.',
  },
  move_submodule: {
    title: 'A submodule changed',
    detail: `Submodule changes can’t be handed off. ${PUSH}`,
  },
  move_leave_out: {
    title: 'A file can’t stay here any more',
    detail: 'Git tracks it now. Undo keeping it here, then try again.',
  },
  move_symlink: {
    title: 'A symbolic link changed',
    detail: `Changed links can’t be handed off. ${PUSH}`,
  },
};

const NAMES_ITS_ENTRY = new Set(['move_symlink', 'move_submodule']);

/** fetch reports a lost connection as a TypeError in the browser's words. */
const UNREACHED: Problem = {
  title: 'Couldn’t connect',
  detail: 'Check that this session’s worker is running and that you’re online, then try again.',
};

export class ExplainedError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.title);
  }
}

/** Adds the path in the worker's words, "Unsupported entry <path>: …", so the person can find it. */
export function refusalProblem(code: string | null | undefined, message: string): Problem {
  const known = code ? REFUSALS[code] : undefined;
  if (!code || !known) return { title: message, detail: '' };
  const path = NAMES_ITS_ENTRY.has(code) && /^Unsupported entry (.+): /.exec(message)?.[1];
  return path ? { ...known, title: `${known.title}: ${path}` } : known;
}

export function describeProblem(error: unknown): Problem {
  if (error instanceof ExplainedError) return error.problem;
  if (error instanceof ApiRequestError && error.code && REFUSALS[error.code]) {
    return refusalProblem(error.code, error.message);
  }
  if (error instanceof TypeError) return UNREACHED;
  const message = error instanceof Error ? error.message : '';
  return { title: message || 'Something went wrong. Try again.', detail: '' };
}

export function sizeProblem(git: Git): Problem | undefined {
  if (git.payloadBytes <= MAX_MOVE_BYTES) return undefined;
  return { title: `The changes are ${sizeText(git.payloadBytes)}`, detail: `${LIMIT} ${PUSH}` };
}

const named = (files: string[], more = 0) => files.join(', ') + (more > 0 ? ` and ${more} more` : '');

/**
 * The files the worker found that would travel and look like secrets. A new one can stay behind, because it is
 * nowhere in the index or the commits. `rest` can't, or the lists were cut too short to tell.
 */
export function secretFiles({ secrets, unstaged }: Git, kept: string[] = []) {
  const added = new Set(unstaged.items.filter(({ kind }) => kind === 'added').map(({ path }) => path));
  const fresh = secrets.items.filter((path) => added.has(path) && !kept.includes(path));
  const rest = secrets.items.filter((path) => !added.has(path));
  const more = secrets.total - secrets.items.length;
  return {
    fresh,
    freshText: named(fresh),
    rest: rest.length > 0 || more > 0 ? named(rest, more) : undefined,
    all: secrets.total ? named(secrets.items, more) : undefined,
  };
}
