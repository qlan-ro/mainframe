// A JSON Schema 2020-12 subset sized to the pinned ACP schema. It fails closed:
// a keyword it does not implement throws instead of passing silently, so an
// upstream schema that starts using one breaks the harness loudly.

const ANNOTATIONS = new Set([
  '$schema',
  '$id',
  '$anchor',
  '$comment',
  'title',
  'description',
  'default',
  'examples',
  'deprecated',
  'readOnly',
  'writeOnly',
  'format',
  'contentEncoding',
  'contentMediaType',
  '$defs',
]);

const ASSERTIONS = new Set([
  '$ref',
  'type',
  'const',
  'enum',
  'properties',
  'required',
  'additionalProperties',
  'propertyNames',
  'unevaluatedProperties',
  'items',
  'minItems',
  'maxItems',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
]);

export class UnsupportedSchemaError extends Error {}

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((value, i) => deepEqual(value, b[i]));
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && deepEqual(a[key], b[key]));
}

function typeMatches(type, value) {
  switch (type) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return Number.isInteger(value);
    case 'array':
      return Array.isArray(value);
    case 'object':
      return value !== null && typeof value === 'object' && !Array.isArray(value);
    default:
      throw new UnsupportedSchemaError(`unsupported type "${type}"`);
  }
}

const isObject = (value) => typeMatches('object', value);

/** Compiles nothing; walks the schema on every call. Fast enough for test traffic. */
export class SchemaValidator {
  constructor(root) {
    this.root = root;
  }

  /** Errors for `value` against `#/$defs/<name>`; an empty array means valid. */
  validateDef(name, value) {
    if (!this.root.$defs?.[name]) throw new UnsupportedSchemaError(`no definition "${name}"`);
    return this.validate({ $ref: `#/$defs/${name}` }, value);
  }

  validate(schema, value, path = '') {
    const errors = [];
    this.#check(schema, value, path, errors);
    return errors;
  }

  isValid(schema, value) {
    return this.validate(schema, value).length === 0;
  }

  resolve(ref) {
    if (!ref.startsWith('#/')) throw new UnsupportedSchemaError(`unsupported $ref "${ref}"`);
    let node = this.root;
    for (const raw of ref.slice(2).split('/')) {
      const part = raw.replaceAll('~1', '/').replaceAll('~0', '~');
      node = node?.[part];
    }
    if (node === undefined) throw new UnsupportedSchemaError(`unresolved $ref "${ref}"`);
    return node;
  }

  #check(schema, value, path, errors) {
    if (schema === true) return;
    if (schema === false) return void errors.push(`${path || '/'}: no value is allowed here`);
    for (const key of Object.keys(schema)) {
      if (ANNOTATIONS.has(key) || key.startsWith('x-')) continue;
      if (!ASSERTIONS.has(key)) throw new UnsupportedSchemaError(`unsupported keyword "${key}" at ${path || '/'}`);
    }
    if (schema.$ref) this.#check(this.resolve(schema.$ref), value, path, errors);
    this.#checkScalar(schema, value, path, errors);
    if (isObject(value)) this.#checkObject(schema, value, path, errors);
    if (Array.isArray(value)) this.#checkArray(schema, value, path, errors);
    this.#checkCombinators(schema, value, path, errors);
  }

  #checkScalar(schema, value, path, errors) {
    const at = path || '/';
    if (schema.type !== undefined) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((type) => typeMatches(type, value))) errors.push(`${at}: expected type ${types.join('|')}`);
    }
    if ('const' in schema && !deepEqual(schema.const, value)) {
      errors.push(`${at}: expected const ${JSON.stringify(schema.const)}`);
    }
    if (schema.enum && !schema.enum.some((entry) => deepEqual(entry, value))) {
      errors.push(`${at}: expected one of ${JSON.stringify(schema.enum)}`);
    }
    if (typeof value === 'string') {
      const length = [...value].length;
      if (schema.minLength !== undefined && length < schema.minLength)
        errors.push(`${at}: shorter than ${schema.minLength}`);
      if (schema.maxLength !== undefined && length > schema.maxLength)
        errors.push(`${at}: longer than ${schema.maxLength}`);
    }
    if (typeof value === 'number') {
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${at}: above ${schema.maximum}`);
    }
  }

  #checkObject(schema, value, path, errors) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push(`${path || '/'}: missing required property "${key}"`);
    }
    const properties = schema.properties ?? {};
    for (const [key, child] of Object.entries(value)) {
      if (key in properties) this.#check(properties[key], child, `${path}/${key}`, errors);
      else if (schema.additionalProperties !== undefined) {
        this.#check(schema.additionalProperties, child, `${path}/${key}`, errors);
      }
      if (schema.propertyNames !== undefined && !this.isValid(schema.propertyNames, key)) {
        errors.push(`${path || '/'}: property name "${key}" is not allowed`);
      }
    }
    if (schema.unevaluatedProperties !== undefined && schema.unevaluatedProperties !== true) {
      throw new UnsupportedSchemaError(`unevaluatedProperties other than true at ${path || '/'}`);
    }
  }

  #checkArray(schema, value, path, errors) {
    const at = path || '/';
    if (schema.minItems !== undefined && value.length < schema.minItems)
      errors.push(`${at}: fewer than ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      errors.push(`${at}: more than ${schema.maxItems} items`);
    if (schema.items !== undefined) value.forEach((item, i) => this.#check(schema.items, item, `${path}/${i}`, errors));
  }

  #checkCombinators(schema, value, path, errors) {
    const at = path || '/';
    for (const sub of schema.allOf ?? []) this.#check(sub, value, path, errors);
    if (schema.anyOf) {
      const branches = schema.anyOf.map((sub) => this.validate(sub, value, path));
      if (!branches.some((found) => found.length === 0)) errors.push(closestFailure(at, 'anyOf', branches));
    }
    if (schema.oneOf) {
      const branches = schema.oneOf.map((sub) => this.validate(sub, value, path));
      const passing = branches.filter((found) => found.length === 0).length;
      if (passing === 0) errors.push(closestFailure(at, 'oneOf', branches));
      if (passing > 1) errors.push(`${at}: matches ${passing} oneOf branches`);
    }
    if (schema.not !== undefined && this.isValid(schema.not, value)) errors.push(`${at}: matches a schema it must not`);
    if (schema.if !== undefined) {
      const branch = this.isValid(schema.if, value) ? schema.then : schema.else;
      if (branch !== undefined) this.#check(branch, value, path, errors);
    }
  }
}

function closestFailure(at, keyword, branches) {
  const best = branches.reduce((a, b) => (b.length < a.length ? b : a));
  return `${at}: no ${keyword} branch matches (closest: ${best.slice(0, 2).join('; ')})`;
}
