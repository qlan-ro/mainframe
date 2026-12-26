import { z } from 'zod';
import { lenient, openString } from './open-values.js';

/**
 * `_meta["_mainframe.dev"]` on an `AvailableCommand`: what runs it, and for a skill the label and
 * scope the app's pickers show. A plain client shows and runs a command without it.
 */
export const CommandOriginSchema = z
  .object({
    source: openString(['mainframe', 'provider', 'skill'] as const),
    adapterId: lenient(z.string()),
    displayName: lenient(z.string()),
    /** What to type after the name, only when the provider or the skill's file says so. */
    argumentHint: lenient(z.string()),
    scope: lenient(openString(['project', 'global', 'plugin'] as const)),
  })
  .loose();
export type CommandOrigin = z.infer<typeof CommandOriginSchema>;
