import type { CloudApi, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { projectRevision } from './project-poll';

/** Without a revision to go by, loops that run side by side still share one answer. */
const FRESH_MS = 5000;
/** A new account name reaches the list with the project's revision, so this is only a backstop. */
const LONGEST_MS = 30 * 60_000;

/** One members read per project for everything that names people, until Cloud says the project changed. */
export function withSharedMembers(api: CloudApi): CloudApi {
  const reads = new Map<string, { revision?: string; at: number; members: Promise<CloudMember[]> }>();
  const usable = (id: string) => {
    const known = reads.get(id);
    const revision = projectRevision(id);
    if (!known || known.revision !== revision) return undefined;
    const longest = revision === undefined ? FRESH_MS : LONGEST_MS;
    return Date.now() - known.at < longest ? known.members : undefined;
  };
  function members(id: string) {
    const known = usable(id);
    if (known) return known;
    const entry = { revision: projectRevision(id), at: Date.now(), members: api.members(id) };
    reads.set(id, entry);
    entry.members.catch(() => {
      if (reads.get(id) === entry) reads.delete(id);
    });
    return entry.members;
  }
  /** This person's own change shows at once, before Cloud's next revision. */
  const changing =
    <A extends [string, ...unknown[]], R>(run: (...args: A) => Promise<R>) =>
    async (...args: A) => {
      try {
        return await run(...args);
      } finally {
        reads.delete(args[0]);
      }
    };
  return { ...api, members, remove: changing(api.remove), transfer: changing(api.transfer) };
}
