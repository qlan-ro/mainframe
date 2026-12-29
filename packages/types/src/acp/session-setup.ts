/**
 * Mainframe's `_meta["_mainframe.dev"]` data for `session/new` and
 * `session/list`. Mirrors `mainframe-types/src/acp/extensions/session_setup.rs`.
 * A plain ACP client sends none of it and gets a chat in the one registered
 * project whose root is its `cwd`.
 */
import { z } from 'zod';

/** `capabilities.session._meta["_mainframe.dev"]` in the `initialize` response. */
export const SessionCapabilitiesMetaSchema = z
  .object({
    /** The `cwd` a non-project `session/new` names; the chat then runs in its own directory below it. */
    scratchRoot: z.string().optional(),
  })
  .loose();
export type SessionCapabilitiesMeta = z.infer<typeof SessionCapabilitiesMetaSchema>;

/** `session/new`'s `_meta["_mainframe.dev"]`. Every field is optional. */
export const NewSessionMetaSchema = z
  .object({
    /** Picks one of several projects registered at `cwd`; `cwd` must be its root, one of its linked folders, or `worktreePath`. */
    projectId: z.string().optional(),
    /** A non-project chat: `cwd` must be the advertised `scratchRoot`. */
    noProject: z.boolean().optional(),
    /** An existing worktree of `projectId`, always paired with `branchName`. */
    worktreePath: z.string().optional(),
    branchName: z.string().optional(),
    /** The linked folder of `projectId` that `worktreePath` belongs to; without a worktree, `cwd` names the folder. */
    boundProjectPath: z.string().optional(),
    model: z.string().optional(),
    permissionMode: z.string().optional(),
    temporary: z.boolean().optional(),
    /** Further linked folders of `projectId` read beside `cwd`, or beside `boundProjectPath` when the session has a worktree. */
    inputFolders: z.array(z.string()).optional(),
    /** The task the session is for, as a `TaskKey`. The chat keeps it. */
    taskKey: z.string().optional(),
    /** Names the request (1 to 128 characters): sending it again returns the session it made, unless that one was archived. */
    requestId: z.string().optional(),
  })
  .loose();
export type NewSessionMeta = z.infer<typeof NewSessionMetaSchema>;

/** `_meta["_mainframe.dev"]` on a `session/new` response and on each `session/list` entry. */
export const SessionSetupMetaSchema = z
  .object({
    projectId: z.string(),
    /** For a non-project chat on `session/new`: the directory it actually runs in. */
    cwd: z.string().optional(),
  })
  .loose();
export type SessionSetupMeta = z.infer<typeof SessionSetupMetaSchema>;
