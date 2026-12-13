// `verify`, `drift`, `upgrade` and `inventory`: the schema-pin half of the CLI.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildInventory, diffInventories, driftCount } from './inventory.mjs';
import { formatJson } from './json-format.mjs';
import { print } from './output.mjs';
import {
  digests,
  fetchUpstream,
  HARNESS_ROOT,
  INVENTORY_FILE,
  loadPin,
  loadPinnedSpec,
  loadSpecFrom,
  PINNED_FILES,
  readJson,
  specFromBuffers,
  verifyVendored,
  writePin,
} from './pin.mjs';
import { SchemaValidator } from './validator.mjs';

export const EXAMPLES_FILE = join(HARNESS_ROOT, 'fixtures', 'session-updates.json');

/** Problems with the 24 named-variant examples; also proves invalid ones are rejected. */
export function exampleProblems(schema) {
  const validator = new SchemaValidator(schema);
  const examples = readJson(EXAMPLES_FILE);
  const branches = schema.$defs.SessionUpdate.anyOf;
  const named = branches.map((b) => b.properties?.sessionUpdate?.const).filter(Boolean);
  const problems = [];
  const covered = new Set(examples.valid.map((u) => u.sessionUpdate));
  for (const tag of named) if (!covered.has(tag)) problems.push(`no example for session update "${tag}"`);
  for (const update of examples.valid) {
    const branch = branches.find((b) => b.properties?.sessionUpdate?.const === update.sessionUpdate);
    if (!branch) problems.push(`example "${update.sessionUpdate}" names no variant of the pinned schema`);
    else for (const error of validator.validate(branch, update)) problems.push(`${update.sessionUpdate}: ${error}`);
  }
  for (const { why, update } of examples.invalid) {
    if (validator.validateDef('SessionUpdate', update).length === 0)
      problems.push(`accepted an invalid update: ${why}`);
  }
  for (const { why, update } of examples.futureCompatible) {
    const errors = validator.validateDef('SessionUpdate', update);
    if (errors.length) problems.push(`rejected a future-compatible update (${why}): ${errors[0]}`);
  }
  return { problems, variants: named.length };
}

export function verify(log = print) {
  const problems = verifyVendored();
  if (problems.length) {
    log(`FAIL vendored files differ from pin/upstream.json:\n  ${problems.join('\n  ')}`);
    return 1;
  }
  const pin = loadPin();
  const spec = loadPinnedSpec();
  const derived = buildInventory(spec, pin.revision);
  const drift = diffInventories(readJson(INVENTORY_FILE), derived);
  if (driftCount(drift) > 0 || readJson(INVENTORY_FILE).revision !== pin.revision) {
    log('FAIL pin/inventory.json does not match the vendored schema; run `inventory --write` and review the diff');
    printDrift(drift, log);
    return 1;
  }
  const examples = exampleProblems(spec.schema);
  if (examples.problems.length) {
    log(`FAIL session update examples:\n  ${examples.problems.join('\n  ')}`);
    return 1;
  }
  const methods = Object.keys(derived.methods).length;
  log(`OK pinned ${pin.repository}@${pin.revision} (${pin.release})`);
  log(
    `OK ${methods} stable methods, ${derived.draftMethods.length} draft-only, ${examples.variants} session update variants`,
  );
  return 0;
}

export function printDrift(drift, log = print) {
  for (const [area, changes] of Object.entries(drift)) {
    if (changes.length === 0) continue;
    log(`${area} (${changes.length}):`);
    for (const change of changes) log(`  ${change}`);
  }
}

async function candidateInventory({ rev, dir }) {
  if (dir) return buildInventory(loadSpecFrom(dir), `dir:${dir}`);
  const files = await fetchUpstream(rev);
  return buildInventory(specFromBuffers(files), rev);
}

/** Exit 0 when the candidate matches the pin, 1 on drift. */
export async function drift(options, log = print) {
  const pinned = readJson(INVENTORY_FILE);
  const candidate = await candidateInventory(options);
  const diff = diffInventories(pinned, candidate);
  const count = driftCount(diff);
  log(`pinned ${pinned.revision} vs ${candidate.revision}: ${count} change(s)`);
  printDrift(diff, log);
  if (options.json)
    writeFileSync(options.json, formatJson({ pinned: pinned.revision, candidate: candidate.revision, diff }));
  return count === 0 ? 0 : 1;
}

/** Re-pins to `rev`; refuses unless the drift was reviewed (`acceptDrift`). */
export async function upgrade({ rev, release, acceptDrift }, log = print) {
  if (!release) throw new Error('--release "<label>" is required, e.g. "schema 2.0.0-beta.8 (date)"');
  const files = await fetchUpstream(rev);
  const candidate = buildInventory(specFromBuffers(files), rev);
  const diff = diffInventories(readJson(INVENTORY_FILE), candidate);
  printDrift(diff, log);
  const licenseChanged = digests(files.LICENSE).sha256 !== loadPin().files.LICENSE?.sha256;
  if (licenseChanged) log('The upstream LICENSE changed: read it before re-pinning.');
  if ((driftCount(diff) > 0 || licenseChanged) && !acceptDrift) {
    log('Drift found. Review it, update scenarios and examples, then rerun with --accept-drift.');
    return 1;
  }
  writePin(rev, release, files);
  writeFileSync(INVENTORY_FILE, formatJson(candidate));
  for (const name of PINNED_FILES) log(`pinned ${name} ${digests(files[name]).sha256}`);
  return verify(log);
}

export function writeInventory(log = print) {
  const pin = loadPin();
  writeFileSync(INVENTORY_FILE, formatJson(buildInventory(loadPinnedSpec(), pin.revision)));
  log(`wrote ${INVENTORY_FILE}`);
  return 0;
}
