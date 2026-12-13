/**
 * Session-scoped `session/update` payloads: terminals, plans, commands, configuration, session
 * info, usage and notices. Lists replace whole; info, usage and terminals patch; notices are
 * transient and never stored.
 */
import { z } from 'zod';
import { lenient, lenientArray, MetaSchema, openString, type OpenString } from './open-values.js';

export const TerminalUpdateSchema = z
  .object({
    terminalId: z.string(),
    command: lenient(z.string()),
    cwd: lenient(z.string()),
    output: lenient(z.object({ data: z.string(), _meta: MetaSchema }).loose()),
    exitStatus: lenient(
      z.object({ exitCode: lenient(z.number().int()), signal: lenient(z.string()), _meta: MetaSchema }).loose(),
    ),
    size: lenient(
      z
        .object({
          cols: z.number().int().min(1).max(65535),
          rows: z.number().int().min(1).max(65535),
          _meta: MetaSchema,
        })
        .loose(),
    ),
    capabilities: lenient(z.object({ cancel: lenient(z.object({}).loose()), _meta: MetaSchema }).loose()),
    _meta: MetaSchema,
  })
  .loose();
export type TerminalUpdate = z.infer<typeof TerminalUpdateSchema>;

/** `data` is independently base64-encoded bytes appended to the terminal's output. */
export const TerminalOutputChunkSchema = z
  .object({ terminalId: z.string(), data: z.string(), _meta: MetaSchema })
  .loose();
export type TerminalOutputChunk = z.infer<typeof TerminalOutputChunkSchema>;

export const PlanEntrySchema = z
  .object({
    content: z.string(),
    priority: openString(['high', 'medium', 'low'] as const),
    status: openString(['pending', 'in_progress', 'completed', 'cancelled'] as const),
    _meta: MetaSchema,
  })
  .loose();
export type PlanEntry = z.infer<typeof PlanEntrySchema>;

/** A future plan type is kept: it still replaces earlier content with the same `planId`. */
export const PlanContentSchema = z.union([
  z
    .object({ type: z.literal('items'), planId: z.string(), entries: lenientArray(PlanEntrySchema), _meta: MetaSchema })
    .loose(),
  z
    .object({
      type: z.literal('markdown'),
      planId: z.string(),
      content: z.string(),
      path: lenient(z.string()),
      _meta: MetaSchema,
    })
    .loose(),
  z.object({ type: z.string().refine((type) => type !== 'items' && type !== 'markdown'), planId: z.string() }).loose(),
]);
export type PlanContent = z.infer<typeof PlanContentSchema>;

export const PlanUpdateSchema = z.object({ plan: PlanContentSchema, _meta: MetaSchema }).loose();
export const PlanRemovedSchema = z.object({ planId: z.string(), _meta: MetaSchema }).loose();

/** A future command type must not display as a slash command, so the list skips it. */
export const AvailableCommandSchema = z
  .object({
    type: z.literal('command'),
    name: z.string(),
    description: z.string(),
    input: lenient(z.object({ type: z.literal('text'), hint: z.string(), _meta: MetaSchema }).loose()),
    _meta: MetaSchema,
  })
  .loose();
export type AvailableCommand = z.infer<typeof AvailableCommandSchema>;

export const AvailableCommandsUpdateSchema = z
  .object({ availableCommands: lenientArray(AvailableCommandSchema), _meta: MetaSchema })
  .loose();

const SelectOptionSchema = z
  .object({ value: z.string(), name: z.string(), description: lenient(z.string()), _meta: MetaSchema })
  .loose();
const SelectGroupSchema = z
  .object({ groupId: z.string(), name: z.string(), options: lenientArray(SelectOptionSchema), _meta: MetaSchema })
  .loose();

const configShared = {
  configId: z.string(),
  name: z.string(),
  description: lenient(z.string()),
  category: lenient(openString(['mode', 'model', 'model_config', 'speed', 'thought_level'] as const)),
  _meta: MetaSchema,
};

/** A future option type is ignored: the agent keeps using its current value. */
export const SessionConfigOptionSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('select'),
      currentValue: z.string(),
      options: z.union([z.array(SelectOptionSchema).min(1), z.array(SelectGroupSchema).min(1)]),
      ...configShared,
    })
    .loose(),
  z.object({ type: z.literal('boolean'), currentValue: z.boolean(), ...configShared }).loose(),
]);
export type SessionConfigOption = z.infer<typeof SessionConfigOptionSchema>;

export const ConfigOptionUpdateSchema = z
  .object({ configOptions: lenientArray(SessionConfigOptionSchema), _meta: MetaSchema })
  .loose();

export const SessionInfoUpdateSchema = z
  .object({ title: lenient(z.string()), updatedAt: lenient(z.string()), _meta: MetaSchema })
  .loose();
export type SessionInfoUpdate = z.infer<typeof SessionInfoUpdateSchema>;

export const CostSchema = z.object({ amount: z.number(), currency: z.string(), _meta: MetaSchema }).loose();
export type Cost = z.infer<typeof CostSchema>;

/** Each field patches the last report, so a cost-only update keeps the reported context window. */
export const UsageUpdateSchema = z
  .object({
    used: z.number().int().nonnegative().nullish(),
    size: z.number().int().nonnegative().nullish(),
    cost: lenient(CostSchema),
    _meta: MetaSchema,
  })
  .loose();
export type UsageUpdate = z.infer<typeof UsageUpdateSchema>;

export const NOTICE_SEVERITIES = ['info', 'warning', 'error'] as const;
export type NoticeSeverity = OpenString<(typeof NOTICE_SEVERITIES)[number]>;

export const NoticeSchema = z
  .object({
    severity: openString(NOTICE_SEVERITIES),
    title: z.string().min(1),
    description: lenient(z.string()),
    _meta: MetaSchema,
  })
  .loose();
export type Notice = z.infer<typeof NoticeSchema>;
