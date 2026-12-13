/**
 * `session/set_config_option`: one change, answered with the session's full refreshed list. The ids
 * mirror `mainframe-acp/src/session_config.rs`; a plain ACP client reads them from the list instead.
 */
import { z } from 'zod';
import type { FeatureKey } from '../adapter.js';
import { lenientArray, MetaSchema, type Meta } from './open-values.js';
import { SessionConfigOptionSchema } from './update-session.js';

export const SET_CONFIG_OPTION_METHOD = 'session/set_config_option';

/** The settings Mainframe offers, in the order its list carries them. */
export const SESSION_CONFIG_IDS = {
  model: 'model',
  effort: 'effort',
  fast: 'fast',
  ultracode: 'ultracode',
  adaptiveThinking: 'adaptive_thinking',
  mode: 'mode',
  plan: 'plan',
} as const;
export type SessionConfigId = (typeof SESSION_CONFIG_IDS)[keyof typeof SESSION_CONFIG_IDS];

export const FEATURE_CONFIG_IDS: Record<FeatureKey, SessionConfigId> = {
  fast: SESSION_CONFIG_IDS.fast,
  ultracode: SESSION_CONFIG_IDS.ultracode,
  adaptiveThinking: SESSION_CONFIG_IDS.adaptiveThinking,
};

export type SessionConfigValue = string | boolean;

export type SetSessionConfigOptionRequest = { sessionId: string; configId: string; _meta?: Meta } & (
  { type: 'id'; value: string } | { type: 'boolean'; value: boolean }
);

/** A list from a setup reply, an update or a set reply; options this client cannot read are dropped. */
export const SessionConfigOptionsSchema = lenientArray(SessionConfigOptionSchema);

export const SetSessionConfigOptionResponseSchema = z
  .object({ configOptions: SessionConfigOptionsSchema, _meta: MetaSchema })
  .loose();
export type SetSessionConfigOptionResponse = z.infer<typeof SetSessionConfigOptionResponseSchema>;
