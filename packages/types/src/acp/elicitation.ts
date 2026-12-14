/**
 * `elicitation/create` in form mode: the agent asks for structured input
 * against a flat schema, and the client accepts it with content, declines it
 * or cancels it. Mirrors `mainframe-types/src/acp/elicitation.rs`. The daemon
 * sends one only to a client that advertised `capabilities.elicitation.form`,
 * for an agent's question; the question a Mainframe card renders rides
 * `_meta["_mainframe.dev"]`.
 */
import { z } from 'zod';

/** Where each question's answer goes in `content`: its field, and the free-text field beside its choices. */
export const FormQuestionFieldSchema = z
  .object({
    field: z.string(),
    other: z.string().nullish(),
  })
  .loose();
export type FormQuestionField = z.infer<typeof FormQuestionFieldSchema>;

/** `_meta["_mainframe.dev"]` of a Mainframe question form: the question and its fields, in order. */
export const FormElicitationMetaSchema = z
  .object({
    controlRequest: z.record(z.string(), z.unknown()),
    questionFields: z.array(FormQuestionFieldSchema),
  })
  .loose();
export type FormElicitationMeta = z.infer<typeof FormElicitationMetaSchema>;

export const FormElicitationRequestSchema = z
  .object({
    mode: z.literal('form'),
    sessionId: z.string(),
    toolCallId: z.string().optional(),
    message: z.string(),
    requestedSchema: z
      .object({
        type: z.literal('object'),
        properties: z.record(z.string(), z.unknown()),
        required: z.array(z.string()).optional(),
      })
      .loose(),
    _meta: z.record(z.string(), z.unknown()).optional(),
  })
  .loose();
export type FormElicitationRequest = z.infer<typeof FormElicitationRequestSchema>;

export const ElicitationContentValueSchema = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
export type ElicitationContentValue = z.infer<typeof ElicitationContentValueSchema>;

/** The client's answer. The daemon reads any other action as `cancel`. */
export const CreateElicitationResponseSchema = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('accept'), content: z.record(z.string(), ElicitationContentValueSchema).optional() })
    .loose(),
  z.object({ action: z.literal('decline') }).loose(),
  z.object({ action: z.literal('cancel') }).loose(),
]);
export type CreateElicitationResponse = z.infer<typeof CreateElicitationResponseSchema>;
