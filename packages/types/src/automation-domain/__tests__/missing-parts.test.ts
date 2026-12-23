/** The empty-part cases the daemon runs too. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { ActionCatalogEntry, ActionField, AutomationDefinition } from '../../automation.js';
import { missingParts } from '../missing-parts.js';

interface Fixture {
  actions: Array<{ id: string; required: string[]; fields: ActionField[] }>;
  cases: Array<{
    name: string;
    definition: AutomationDefinition;
    saved?: AutomationDefinition;
    issues: Array<{ stepId?: string; triggerId?: string; level: string; message: string }>;
  }>;
}

const { actions, cases } = JSON.parse(
  readFileSync(new URL('../../../fixtures/automations/missing-parts.json', import.meta.url), 'utf-8'),
) as Fixture;

const CATALOG = actions.map(({ id, required, fields }): ActionCatalogEntry => ({
  id,
  title: id,
  group: 'builtin',
  auth: 'none',
  paramsSchema: { required },
  fields,
  outputs: [],
}));

it.each(cases)('$name', ({ definition, saved, issues }) => {
  const found = missingParts(definition, CATALOG, saved).map(({ stepId, triggerId, level, msg }) => ({
    ...(stepId === null ? { triggerId } : { stepId }),
    level,
    message: msg,
  }));
  expect(found).toEqual(issues);
});
