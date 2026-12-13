// Schema-backed checks for single JSON-RPC frames, keyed by the pinned
// schema's own method table (`x-methods`).

import { buildInventory } from './inventory.mjs';
import { loadPin, loadPinnedSpec } from './pin.mjs';
import { SchemaValidator } from './validator.mjs';

const defName = (ref) => ref.replace('#/$defs/', '');

export class ProtocolSchema {
  constructor(spec) {
    this.schema = spec.schema;
    this.validator = new SchemaValidator(spec.schema);
    this.methods = spec.schema['x-methods'];
    this.inventory = buildInventory(spec, 'pinned');
  }

  static pinned() {
    return new ProtocolSchema(loadPinnedSpec());
  }

  get revision() {
    return loadPin().revision;
  }

  /** Errors for `value` against `#/$defs/<name>`. */
  check(name, value) {
    return this.validator.validateDef(name, value);
  }

  /** The definition a method uses on one side for `request`, `result` or `notification`. */
  shape(side, method, kind) {
    const ref = this.methods[side]?.[method]?.[kind];
    return ref ? defName(ref) : undefined;
  }

  isStandard(method) {
    return Object.values(this.methods).some((entries) => method in entries);
  }

  /** Property names a definition declares, through its combinators. */
  fieldsOf(name) {
    return new Set(this.inventory.defs[name]?.fields ?? []);
  }

  /** Keys of `object` that the definition does not declare; `_meta` is always allowed. */
  undeclaredFields(name, object) {
    if (!object || typeof object !== 'object') return [];
    const fields = this.fieldsOf(name);
    return Object.keys(object).filter((key) => key !== '_meta' && !fields.has(key));
  }

  /** Violations in one frame the agent sent, given the method of the request it answers. */
  checkAgentFrame(message, answeredMethod) {
    if (Array.isArray(message)) return ['agent sent a JSON-RPC batch; ACP forbids batches'];
    if (message?.jsonrpc !== '2.0') return ['frame is not a JSON-RPC 2.0 object'];
    if ('method' in message) return this.#checkAgentMessage(message);
    return this.#checkResponse(message, answeredMethod);
  }

  #checkAgentMessage(message) {
    const { method } = message;
    if (typeof method !== 'string') return ['method is not a string'];
    if (method.startsWith('_')) return [];
    const kind = 'id' in message ? 'request' : 'notification';
    const side = method.startsWith('$/') ? 'protocol' : 'client';
    const shape = this.shape(side, method, kind);
    if (!shape) return [`agent sent ${kind} "${method}", which the pinned schema does not define for ${side}s`];
    return this.check(shape, message.params ?? {}).map((error) => `${method} params ${error}`);
  }

  #checkResponse(message, answeredMethod) {
    const hasResult = 'result' in message;
    const hasError = 'error' in message;
    if (hasResult === hasError) return ['response must carry exactly one of result and error'];
    if (hasError) return this.check('Error', message.error).map((error) => `error object ${error}`);
    if (!answeredMethod || answeredMethod.startsWith('_')) return [];
    const shape = this.shape('agent', answeredMethod, 'result');
    if (!shape) return [];
    return this.check(shape, message.result).map((error) => `${answeredMethod} result ${error}`);
  }
}
