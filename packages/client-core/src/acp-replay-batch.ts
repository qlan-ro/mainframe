import type { AcpReplayRuntime } from './acp-runtime';
/**
 * Decodes one `_mainframe.dev/replay_batch` notification (spec Decision 42)
 * back into the `session/update` payloads it carries: standard base64 of a
 * zlib-deflated JSON array. Inflating is synchronous (`fflate`), so a batch
 * dispatches in the same task it arrived in and can never be overtaken by
 * the `replay_complete` that follows it on the wire.
 *
 * A batch that cannot be decoded is dropped whole, never applied in part;
 * the replay window's own item-count check reports the gap. Each update is
 * still validated individually, exactly like a single `session/update`.
 */
import { strFromU8, unzlibSync } from 'fflate';
import { issuePaths } from './acp-schema-issues';
import {
  AnySessionUpdateSchema,
  isKnownSessionUpdate,
  REPLAY_BATCH_ENCODING,
  type ReplayBatchParams,
  type SessionUpdate,
} from '@qlan-ro/mainframe-types';

/** A batch's decoded JSON array, or `undefined` when the batch as a whole is unusable. */
export function inflateReplayBatch(params: ReplayBatchParams, runtime: AcpReplayRuntime): unknown[] | undefined {
  if (params.encoding !== REPLAY_BATCH_ENCODING) {
    runtime.warn(`[acp-client] dropped a replay batch with an unsupported encoding "${params.encoding}"`);
    return undefined;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(unzlibSync(runtime.decodeBase64(params.data))));
  } catch (error) {
    // The type only: a JSON parse error quotes the payload it failed on.
    runtime.warn(
      `[acp-client] dropped an undecodable replay batch (${error instanceof Error ? error.name : typeof error})`,
    );
    return undefined;
  }
  if (!Array.isArray(raw)) {
    runtime.warn('[acp-client] dropped a replay batch that did not decode to an array');
    return undefined;
  }
  return raw;
}

/** The batch's updates in replay order, or `undefined` when the batch as a whole is unusable. */
export function decodeReplayBatch(params: ReplayBatchParams, runtime: AcpReplayRuntime): ValidatedBatch | undefined {
  const raw = inflateReplayBatch(params, runtime);
  return raw && validateBatchUpdates(raw, params.count, runtime);
}

/** `complete`: every one of the batch's `count` entries parsed, including future types left out of `updates`. */
export interface ValidatedBatch {
  updates: SessionUpdate[];
  complete: boolean;
}

/**
 * Checks each entry like a single `session/update`, dropping (and logging) the malformed ones; a
 * valid future update type counts as usable but is left out of `updates`.
 * Shared by the base64 batches and the binary frames, so both reject the same input.
 */
export function validateBatchUpdates(raw: unknown[], count: number, runtime: AcpReplayRuntime): ValidatedBatch {
  const updates: SessionUpdate[] = [];
  let usable = 0;
  raw.forEach((entry, index) => {
    const parsed = AnySessionUpdateSchema.safeParse(entry);
    if (!parsed.success) {
      runtime.warn(
        `[acp-client] dropped malformed update ${index} inside a replay batch at ${issuePaths(parsed.error.issues)}`,
      );
      return;
    }
    usable += 1;
    if (isKnownSessionUpdate(parsed.data)) updates.push(parsed.data);
  });
  if (usable !== count) {
    runtime.warn(`[acp-client] replay batch carried ${usable} usable updates, expected ${count}`);
  }
  return { updates, complete: usable === count };
}
