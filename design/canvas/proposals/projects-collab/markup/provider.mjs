import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../../../../packages/ui/src/features/shared/ProviderLogo.tsx', import.meta.url), 'utf8');

export function providerMark(name) {
  const shape = source.split(`case '${name}':`)[1]?.match(/<path d="([^"]+)"/)?.[1];
  if (!shape) throw new Error(`Missing provider mark: ${name}`);
  return `<svg aria-hidden="true" class="provider-mark" viewBox="0 0 24 24" fill="currentColor"><path d="${shape}"></path></svg>`;
}
