/**
 * How the composer asks for Steer (C9): a flag on the appended message's
 * `runConfig.custom`, read by `sendChatMessage`. It rides the run config
 * because that is the only per-send field assistant-ui carries through
 * `thread.append` untouched.
 */
import type { AppendMessage } from '@assistant-ui/react';
import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import { fileReferenceOf } from '../file-reference/file-reference-store';

const STEER_KEY = 'mainframeSteer';

type RunConfig = AppendMessage['runConfig'];

export function withSteer(runConfig: RunConfig): RunConfig {
  return { ...runConfig, custom: { ...runConfig?.custom, [STEER_KEY]: true } };
}

export function wantsSteer(message: Pick<AppendMessage, 'runConfig'>): boolean {
  return message.runConfig?.custom?.[STEER_KEY] === true;
}

/** A send's meta: Steer when asked mid-run, never with a referenced file, which must start a turn of its own. */
export function sendMetaOf(message: Pick<AppendMessage, 'runConfig'>, canSteer: boolean): PromptSendMeta {
  const fileReference = fileReferenceOf(message);
  if (fileReference) return { turnContext: { fileReference } };
  return canSteer && wantsSteer(message) ? { delivery: 'steer' } : {};
}
