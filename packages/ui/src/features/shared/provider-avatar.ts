/**
 * The one source for a provider's brand hue, which `ProviderLogo` paints its
 * avatar badge and its bare marks from.
 *
 * Brand identity, not theme: these hues belong to Anthropic, OpenAI and Google,
 * so they are literals rather than tokens — a preset swap must not re-tint a
 * brand. Providers without a brand mark fall back to the muted ink at the
 * call site (`null` here), which is also how the unknown provider reads.
 */
export type ProviderAvatarId = 'claude' | 'openai' | 'gemini' | 'grok' | 'opencode' | 'unknown';

export interface ProviderAvatarMeta {
  background: string;
  color: string;
}

/** Badge paint for the logo avatar — only the providers with a filled mark. */
export const PROVIDER_AVATAR: Partial<Record<ProviderAvatarId, ProviderAvatarMeta>> = {
  claude: { background: '#d97757', color: '#ffffff' },
  openai: { background: '#19c37d', color: '#ffffff' },
};

/** The avatar background where one exists, plus Gemini's blue, which has no badge. */
const PROVIDER_HUE: Partial<Record<ProviderAvatarId, string>> = {
  claude: PROVIDER_AVATAR.claude?.background,
  openai: PROVIDER_AVATAR.openai?.background,
  gemini: '#4285f4',
};

export function providerAvatarId(adapterId: string): ProviderAvatarId {
  switch (adapterId) {
    case 'claude':
      return 'claude';
    case 'codex':
      return 'openai';
    case 'agy':
    case 'gemini':
      return 'gemini';
    case 'grok':
      return 'grok';
    case 'opencode':
      return 'opencode';
    default:
      return 'unknown';
  }
}

/** A bare mark's ink: brands whose mark is coloured keep it; a monochrome mark (OpenAI's, xAI's) takes the muted ink. */
export function providerMarkColor(adapterId: string): string | null {
  const id = providerAvatarId(adapterId);
  return id === 'openai' ? null : (PROVIDER_HUE[id] ?? null);
}
