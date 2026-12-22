// JSON written the way the repository's Prettier config (printWidth 120)
// prints it, so generated files pass `pnpm format:check` without a Prettier run.

const WIDTH = 120;

function isPrimitive(value) {
  return value === null || typeof value !== 'object';
}

function render(value, indent, prefix, suffix) {
  if (isPrimitive(value)) return JSON.stringify(value);
  const pad = '  '.repeat(indent + 1);
  const close = '  '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every(isPrimitive)) {
      const flat = `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
      if ('  '.repeat(indent).length + prefix.length + flat.length + suffix.length <= WIDTH) return flat;
    }
    const items = value.map((item, i) => pad + render(item, indent + 1, '', i < value.length - 1 ? ',' : ''));
    return `[\n${items.join(',\n')}\n${close}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return '{}';
  const lines = entries.map(([key, item], i) => {
    const keyPrefix = `${JSON.stringify(key)}: `;
    return pad + keyPrefix + render(item, indent + 1, keyPrefix, i < entries.length - 1 ? ',' : '');
  });
  return `{\n${lines.join(',\n')}\n${close}}`;
}

export function formatJson(value) {
  return `${render(value, 0, '', '')}\n`;
}
