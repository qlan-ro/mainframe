// The protocol surface the harness depends on, derived from the schema and
// manifests: methods, session update variants and the fields of every
// definition. Diffing two inventories is the upstream drift check.

const SIDES = { agentMethods: 'agent', clientMethods: 'client', protocolMethods: 'protocol' };

function refName(ref) {
  return ref?.startsWith('#/$defs/') ? ref.slice('#/$defs/'.length) : ref;
}

function manifestMethods(manifest) {
  const methods = {};
  for (const [group, side] of Object.entries(SIDES)) {
    for (const name of Object.values(manifest[group] ?? {})) methods[name] = side;
  }
  return methods;
}

function methodInventory(schema, meta) {
  const listed = manifestMethods(meta);
  const typed = schema['x-methods'] ?? {};
  const methods = {};
  for (const [name, side] of Object.entries(listed)) {
    const shapes = typed[side]?.[name] ?? {};
    methods[name] = {
      side,
      ...Object.fromEntries(Object.entries(shapes).map(([kind, ref]) => [kind, refName(ref)])),
    };
  }
  for (const [side, entries] of Object.entries(typed)) {
    for (const name of Object.keys(entries)) {
      if (!listed[name]) methods[name] = { side, unlisted: true };
    }
  }
  return sortKeys(methods);
}

/** The `sessionUpdate` tags of the named variants, in schema order. */
export function sessionUpdateVariants(schema) {
  return schema.$defs.SessionUpdate.anyOf.map((branch) => branch.properties?.sessionUpdate?.const).filter(Boolean);
}

function walkShape(node, shape, required) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach((child) => walkShape(child, shape, required));
  if (node.$ref) shape.refs.add(refName(node.$ref));
  if (node.const !== undefined && typeof node.const !== 'object') shape.constants.add(String(node.const));
  for (const value of node.enum ?? []) shape.constants.add(String(value));
  for (const key of node.required ?? []) required.add(key);
  for (const [name, child] of Object.entries(node.properties ?? {})) {
    shape.fields.add(name);
    walkShape(child, shape, new Set());
  }
  for (const key of ['allOf', 'anyOf', 'oneOf', 'items', 'additionalProperties', 'not', 'if', 'then', 'else']) {
    if (node[key] && typeof node[key] === 'object') walkShape(node[key], shape, required);
  }
}

function defInventory(def) {
  const shape = { fields: new Set(), constants: new Set(), refs: new Set() };
  const required = new Set();
  walkShape(def, shape, required);
  return {
    fields: [...shape.fields].sort(),
    required: [...required].filter((name) => shape.fields.has(name)).sort(),
    constants: [...shape.constants].sort(),
    refs: [...shape.refs].sort(),
  };
}

function sortKeys(object) {
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, object[key]]),
  );
}

export function buildInventory({ schema, meta, metaUnstable }, revision) {
  const stable = new Set(Object.keys(manifestMethods(meta)));
  const draft = Object.keys({ ...manifestMethods(metaUnstable), ...proxyMethods(metaUnstable) })
    .filter((name) => !stable.has(name))
    .sort();
  return {
    revision,
    protocolVersion: meta.version,
    methods: methodInventory(schema, meta),
    draftMethods: draft,
    sessionUpdates: sessionUpdateVariants(schema),
    defs: sortKeys(Object.fromEntries(Object.entries(schema.$defs).map(([name, def]) => [name, defInventory(def)]))),
  };
}

function proxyMethods(manifest) {
  return Object.fromEntries(Object.values(manifest.proxyMethods ?? {}).map((name) => [name, 'proxy']));
}

function setDiff(before = [], after = []) {
  const a = new Set(before);
  const b = new Set(after);
  return { added: [...b].filter((x) => !a.has(x)), removed: [...a].filter((x) => !b.has(x)) };
}

function pushSetChanges(changes, label, before, after) {
  const { added, removed } = setDiff(before, after);
  for (const name of added) changes.push(`${label} added: ${name}`);
  for (const name of removed) changes.push(`${label} removed: ${name}`);
}

function methodChanges(before, after) {
  const changes = [];
  pushSetChanges(changes, 'method', Object.keys(before.methods), Object.keys(after.methods));
  for (const [name, shape] of Object.entries(after.methods)) {
    const old = before.methods[name];
    if (old && JSON.stringify(old) !== JSON.stringify(shape)) {
      changes.push(`method changed: ${name} ${JSON.stringify(old)} -> ${JSON.stringify(shape)}`);
    }
  }
  pushSetChanges(changes, 'draft method', before.draftMethods, after.draftMethods);
  return changes;
}

function defChanges(before, after) {
  const changes = [];
  pushSetChanges(changes, 'definition', Object.keys(before.defs), Object.keys(after.defs));
  for (const [name, shape] of Object.entries(after.defs)) {
    const old = before.defs[name];
    if (!old) continue;
    for (const key of ['fields', 'required', 'constants', 'refs']) {
      pushSetChanges(changes, `${name}.${key}`, old[key], shape[key]);
    }
  }
  return changes;
}

/** Human-readable drift between two inventories, grouped by area; empty groups mean no drift. */
export function diffInventories(before, after) {
  const versions =
    before.protocolVersion === after.protocolVersion
      ? []
      : [`protocolVersion ${before.protocolVersion} -> ${after.protocolVersion}`];
  const updates = [];
  pushSetChanges(updates, 'session update', before.sessionUpdates, after.sessionUpdates);
  return {
    protocolVersion: versions,
    methods: methodChanges(before, after),
    sessionUpdates: updates,
    fields: defChanges(before, after),
  };
}

export function driftCount(diff) {
  return Object.values(diff).reduce((total, changes) => total + changes.length, 0);
}
