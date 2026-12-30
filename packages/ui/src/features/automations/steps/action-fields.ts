/**
 * `ActionCatalogEntry.fields`/`hasOutputAs` are the daemon's field schema
 * (Part 0 of the 2026-08-18 automations-provider-connections plan) — a
 * sibling of the wire `paramsSchema` (JSON Schema, validated server-side),
 * not a translation of it: JSON Schema can't express "this is a code
 * editor" or "this is a token-accepting chip field". `asActionParamsSchema`
 * below narrows the whole catalog entry defensively rather than trusting
 * its shape — a foreign/future entry (an MCP tool, an older daemon with no
 * `fields`) renders as an empty form instead of crashing. §9 still flags one
 * gap this doesn't close: Notion's row columns need a database-schema
 * lookup endpoint that doesn't exist, so `notion.add_row` only gets a
 * `databaseId` field — the `'columns'` control below stays a valid, unused
 * shape for when that endpoint ships.
 *
 * Every param field commits into `RunActionStep.params[key]` (always
 * `ChipText` — contract §1, no raw-JSON variant). `'text'`/`'select'` fields
 * are the plain, non-tokenizable subset ts153 chose `type: 'text'` for
 * (branch base, org/project names, HTTP method): they read/write a single
 * literal `ChipText` part (`[value]`), never open the token picker. `auth`/
 * `credentialLabelHint` already live on `ActionCatalogEntry` itself, so
 * there is no `'credential'` control here — `ActionConfig` renders
 * `CredentialConnect` directly from those two real fields, patching the
 * step's top-level `credential`, never a params entry.
 */
import type { ActionCatalogEntry, ChipText, RunActionStep } from '../contract';
import { requiredParams } from '../domain/validate';

export type ActionFieldControl = 'text' | 'select' | 'chip' | 'chiparea' | 'code' | 'columns';

export interface ActionFieldSchema {
  key: string;
  label: string;
  control: ActionFieldControl;
  /** `select`, and the sibling select a `columns` field reads. */
  options?: string[];
  placeholder?: string;
  /** Field only renders when a sibling `select`/`text` field equals this value. */
  showWhen?: { key: string; equals: string };
  /** The action cannot run without it. */
  required?: boolean;
  /** `columns` control only: which sibling field's value picks the column set. */
  columnsSourceKey?: string;
  /** `columns` control only: sibling field value -> the column names it renders as rows. */
  columnsByOption?: Record<string, string[]>;
}

export interface ActionParamsSchema {
  fields: ActionFieldSchema[];
  /** `run_command`/`files.read` only: renders the Text/Lines segment that patches `step.outputAs` directly (not a params entry — contract §1). */
  hasOutputAs?: boolean;
}

function isFieldSchema(value: unknown): value is ActionFieldSchema {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { key?: unknown }).key === 'string' &&
    typeof (value as { label?: unknown }).label === 'string' &&
    typeof (value as { control?: unknown }).control === 'string'
  );
}

/** Defensive narrowing of a catalog entry's `fields`/`hasOutputAs` — a malformed/foreign entry (an MCP tool, an older daemon with no `fields`) renders as an empty form instead of crashing. */
export function asActionParamsSchema(entry: unknown): ActionParamsSchema {
  if (typeof entry !== 'object' || entry === null) return { fields: [] };
  const fields = (entry as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return { fields: [] };
  const required = requiredParams(entry as ActionCatalogEntry);
  return {
    fields: fields
      .filter(isFieldSchema)
      .map((field) => (field.showWhen || required.includes(field.key) ? { ...field, required: true } : field)),
    hasOutputAs: (entry as { hasOutputAs?: unknown }).hasOutputAs === true,
  };
}

/**
 * Where a step's token is stored. A named provider has one token for every step. An action without
 * a provider, such as an HTTP request, calls a different service in each step, so each step has its own.
 */
export function credentialTarget(
  action: ActionCatalogEntry,
  step: RunActionStep,
): { service: string; displayName?: string; ownToStep?: boolean; inUse?: boolean } {
  if (action.credentialLabelHint) return { service: action.credentialLabelHint };
  const own = `step-${step.id}`;
  const service = step.credential ?? own;
  return {
    service,
    displayName: service === own ? action.title : undefined,
    ownToStep: service === own,
    inUse: step.credential !== undefined,
  };
}

/** What a freshly picked action starts with: the first option of each choice it needs. */
export function startingParams(catalog: ActionCatalogEntry[], actionId: string): Record<string, ChipText> {
  const { fields } = asActionParamsSchema(catalog.find((action) => action.id === actionId));
  return Object.fromEntries(
    fields.flatMap(({ key, control, required, options }) =>
      control === 'select' && required && options?.[0] ? [[key, [options[0]]]] : [],
    ),
  );
}

export function singlePart(value: ChipText): string {
  const first = value[0];
  return typeof first === 'string' ? first : '';
}
