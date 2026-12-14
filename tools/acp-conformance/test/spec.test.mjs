import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { buildInventory, diffInventories, driftCount } from '../lib/inventory.mjs';
import {
  HARNESS_ROOT,
  INVENTORY_FILE,
  loadPin,
  loadPinnedSpec,
  loadSpecFrom,
  readJson,
  VENDOR_DIR,
  verifyVendored,
} from '../lib/pin.mjs';
import { EXAMPLES_FILE, exampleProblems } from '../lib/spec-commands.mjs';
import { readKnownFailures } from '../smoke/smoke-commands.mjs';
import { SchemaValidator, UnsupportedSchemaError } from '../lib/validator.mjs';

const spec = loadPinnedSpec();
const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-spec-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

describe('pin', () => {
  test('the vendored files match the pinned revision byte for byte', () => {
    assert.match(loadPin().revision, /^6cfd016aa671d049c7ae35a0354f09b68168050c$/);
    assert.deepEqual(verifyVendored(), []);
  });

  const TAMPERED = [
    { file: 'meta.json', from: 'session/close', to: 'session/clos3' },
    { file: 'LICENSE', from: 'Apache License', to: 'Apache L1cense' },
  ];
  for (const { file, from, to } of TAMPERED) {
    test(`a single changed byte in the vendored ${file} is reported`, () => {
      const dir = join(scratch, `tampered-${file}`);
      cpSync(VENDOR_DIR, dir, { recursive: true });
      writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8').replace(from, to));
      assert.match(verifyVendored(loadPin(), dir).join('\n'), new RegExp(`^${file}: gitBlobSha1`));
    });
  }

  test('the committed inventory is exactly what the vendored schema derives', () => {
    assert.equal(driftCount(diffInventories(readJson(INVENTORY_FILE), buildInventory(spec, 'x'))), 0);
  });
});

describe('drift', () => {
  test('method, update variant and field changes are each named', () => {
    const changed = structuredClone(spec);
    delete changed.meta.agentMethods.session_close;
    delete changed.schema['x-methods'].agent['session/close'];
    changed.schema.$defs.SessionUpdate.anyOf[20].properties.sessionUpdate.const = 'replay_done';
    delete changed.schema.$defs.PromptResponse.properties.messageId;
    changed.schema.$defs.PromptResponse.required = [];
    const diff = diffInventories(buildInventory(spec, 'a'), buildInventory(changed, 'b'));
    assert.ok(diff.methods.includes('method removed: session/close'));
    assert.ok(diff.sessionUpdates.includes('session update added: replay_done'));
    assert.ok(diff.sessionUpdates.includes('session update removed: replay_complete'));
    assert.ok(diff.fields.includes('PromptResponse.fields removed: messageId'));
    assert.ok(diff.fields.includes('PromptResponse.required removed: messageId'));
  });

  test('a directory with the pinned files shows no drift', () => {
    assert.equal(
      driftCount(diffInventories(buildInventory(spec, 'a'), buildInventory(loadSpecFrom(VENDOR_DIR), 'b'))),
      0,
    );
  });

  test('the inventory holds the 21 stable methods and 24 named update variants', () => {
    const inventory = buildInventory(spec, 'x');
    assert.equal(Object.keys(inventory.methods).length, 21);
    assert.equal(inventory.sessionUpdates.length, 24);
    assert.ok(!inventory.draftMethods.some((name) => name in inventory.methods));
  });
});

describe('session update examples', () => {
  test('one valid example per named variant, invalid ones rejected, future ones kept', () => {
    assert.deepEqual(exampleProblems(spec.schema), { problems: [], variants: 24 });
  });
});

describe('known failures', () => {
  test('the recorded baseline loads: every id names a scenario and has a reason, within the standard group', () => {
    const { failures, groups } = readKnownFailures(join(HARNESS_ROOT, 'baselines', 'main-0a572cd47.json'));
    assert.ok(Object.keys(failures).length > 0);
    assert.deepEqual(groups, ['standard']);
  });

  const REFUSED = [
    {
      name: 'a stale id',
      file: { failures: { 'session.renamed': 'x' } },
      match: /unknown scenario ids session\.renamed/,
    },
    {
      name: 'an entry without a reason',
      file: { failures: { 'init.handshake': { blockedBy: 'session/new' } } },
      match: /need a string reason: init\.handshake/,
    },
    {
      name: 'an id outside the fixture groups the record covers',
      file: { groups: ['standard'], failures: { 'plan.proposal-gate': 'x' } },
      match: /plan\.proposal-gate lie outside the groups it covers/,
    },
    {
      name: 'an unknown fixture group',
      file: { groups: ['standard', 'gates'] },
      match: /groups must list fixture groups/,
    },
  ];
  for (const { name, file, match } of REFUSED) {
    test(`refuses ${name}`, () => {
      const path = join(scratch, 'refused.json');
      writeFileSync(path, JSON.stringify(file));
      assert.throws(() => readKnownFailures(path), match);
    });
  }
});

describe('validator', () => {
  const validator = new SchemaValidator(spec.schema);

  test('an unimplemented keyword fails closed', () => {
    assert.throws(() => validator.validate({ patternProperties: {} }, {}), UnsupportedSchemaError);
    assert.throws(() => validator.validate({ $ref: 'https://example.com/x' }, {}), UnsupportedSchemaError);
  });

  test('agrees with Ajv 8 (draft 2020-12, formats off) on every fixture when Ajv is installed', (t) => {
    let Ajv;
    try {
      Ajv = createRequire(join(process.cwd(), 'package.json'))('ajv/dist/2020').default;
    } catch {
      return t.skip(
        'ajv is not resolvable from the working directory; run from the repository root after pnpm install',
      );
    }
    const ajv = new Ajv({ strict: false, validateFormats: false });
    ajv.addSchema({ $defs: spec.schema.$defs }, 'acp');
    const viaAjv = ajv.getSchema('acp#/$defs/SessionUpdate');
    const examples = readJson(EXAMPLES_FILE);
    const updates = [...examples.valid, ...[...examples.invalid, ...examples.futureCompatible].map((e) => e.update)];
    for (const valid of examples.valid) {
      for (const key of Object.keys(valid).filter((k) => k !== 'sessionUpdate')) {
        const without = { ...valid };
        delete without[key];
        updates.push(without, { ...valid, [key]: 12345 }, { ...valid, [key]: null });
      }
    }
    assert.ok(updates.length > 150);
    for (const update of updates) {
      const ours = validator.validateDef('SessionUpdate', update).length === 0;
      assert.equal(ours, viaAjv(update), `disagreement on ${JSON.stringify(update)}`);
    }
  });
});
