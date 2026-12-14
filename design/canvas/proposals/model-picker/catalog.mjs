// Level lists follow the adapters' catalogs: models_catalog.rs for Claude, `model/list` for Codex.
export const EFFORTS = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
  ultra: 'Ultra',
};
const RANK = Object.keys(EFFORTS);
const TO_HIGH = ['low', 'medium', 'high'];
const TO_MAX = [...TO_HIGH, 'max'];
const TO_XHIGH = [...TO_HIGH, 'xhigh', 'max'];
const TO_ULTRA = [...TO_XHIGH, 'ultra'];

/** `short` is the name under the list, beside the effort slider. */
const model = (id, label, efforts = [], more = {}) => ({
  id,
  label,
  short: label
    .replace(/^GPT-/, '')
    .replace(/^.* - /, '')
    .replaceAll('-', ' '),
  efforts,
  features: [],
  ...more,
});
const claude = (id, label, efforts, more) => {
  const features = [...(efforts?.includes('xhigh') ? ['ultracode'] : []), ...(efforts ? ['adaptive'] : [])];
  return model(id, label, efforts, {
    src: 'claude',
    features: more?.fast ? ['fast', ...features] : features,
    older: more?.older,
  });
};
const codex = (id, label, efforts = TO_ULTRA) =>
  model(id, label, efforts, { src: 'codex', features: ['fast', 'cyber'] });

const CLAUDE_MODELS = [
  claude('default', 'Use CLI setting · Opus 5.5', TO_XHIGH, { fast: true }),
  claude('opus-5-5', 'Opus 5.5', TO_XHIGH, { fast: true }),
  claude('opus-5', 'Opus 5', TO_XHIGH, { fast: true }),
  claude('fable-5-2', 'Fable 5.2', TO_XHIGH),
  claude('fable-5-1', 'Fable 5.1', TO_XHIGH),
  claude('fable-5', 'Fable 5', TO_XHIGH),
  claude('sonnet-5-5', 'Sonnet 5.5', TO_XHIGH),
  claude('sonnet-5', 'Sonnet 5', TO_XHIGH),
  claude('haiku-5-5', 'Haiku 5.5', TO_XHIGH),
  claude('haiku-4-5', 'Haiku 4.5'),
  claude('opus-4-8', 'Opus 4.8', TO_XHIGH, { older: true }),
  claude('opus-4-7', 'Opus 4.7', TO_XHIGH, { older: true }),
  claude('opus-4-6', 'Opus 4.6', TO_MAX, { older: true }),
  claude('sonnet-4-6', 'Sonnet 4.6', TO_MAX, { older: true }),
  claude('opus-4-5', 'Opus 4.5', TO_HIGH, { older: true }),
  claude('sonnet-4-5', 'Sonnet 4.5', undefined, { older: true }),
  claude('opus-4-1', 'Opus 4.1', undefined, { older: true }),
];

const PROXY_LABELS = [
  ...['6.2 Astra', '6.2 Sol', '6.1 Terra', '6.1 Sol', '6 Astra', '6 Sol', '6 Luna', '5.6 Luna'].map(
    (name) => `OpenAI - GPT ${name}`,
  ),
  ...['Thinking', 'Plain', 'Code', 'Code Highspeed'].map((cut) => `Moonshot - Kimi K3 ${cut}`.replace(' Plain', '')),
  ...['Code', 'Code Highspeed'].map((cut) => `Moonshot - Kimi K2.7 ${cut}`),
  ...['4.2 Thinking', '4.2', '4.2 Fast', 'Code Fast 2'].map((name) => `xAI - Grok ${name}`),
  ...['5.2', '5.2 Air', '5.1'].map((name) => `Z.ai - GLM ${name}`),
  ...['V4 Thinking', 'V4', 'V4 Flash'].map((name) => `DeepSeek - DeepSeek ${name}`),
];
const PROXY_MODELS = PROXY_LABELS.map((label) =>
  model(`proxy-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label, [], { src: 'proxy' }),
);

// The six rows of the owner's reference, names as written there.
const CODEX_MODELS = [
  codex('gpt-6.2-sol', 'GPT-6.2-Sol'),
  codex('gpt-6.2-astra', 'GPT-6.2-Astra'),
  codex('gpt-6.1-terra', 'GPT-6.1 Terra'),
  codex('gpt-6.1-sol', 'GPT-6.1-Sol'),
  codex('gpt-6-astra', 'GPT-6-Astra'),
  codex('gpt-6-luna', 'GPT-6-Luna', TO_XHIGH),
];

/**
 * The glyph strip, in the reference's order. The proxy runs on the Claude adapter, so moving
 * between Claude and the proxy is a model change, not a provider switch.
 * `fallback`: the effort a chat gets while nobody chose one, and who set it.
 */
const CLAUDE_FALLBACK = { level: 'high', from: 'Settings' };
const PROVIDERS = {
  codex: {
    id: 'codex',
    adapter: 'codex',
    name: 'Codex',
    models: CODEX_MODELS,
    fallback: { level: 'high', from: 'your Codex config' },
  },
  claude: { id: 'claude', adapter: 'claude', name: 'Claude', models: CLAUDE_MODELS, fallback: CLAUDE_FALLBACK },
  proxy: { id: 'proxy', adapter: 'claude', name: 'CLIProxyAPI', models: PROXY_MODELS, fallback: CLAUDE_FALLBACK },
};

export const FEATURES = {
  fast: { label: 'Fast', name: 'Fast mode', icon: 'zap', hint: 'Faster output; may draw on usage credits' },
  cyber: {
    label: 'Cyber',
    name: 'Cyber',
    icon: 'fingerprint',
    hint: 'Prototype only: copied from the reference, no Mainframe or Codex setting behind it',
    prototype: true,
  },
  ultracode: {
    label: 'Ultracode',
    name: 'Ultracode',
    icon: 'workflow',
    hint: 'Extra-high effort and dynamic workflows',
  },
  adaptive: {
    label: 'Adaptive',
    name: 'Adaptive thinking',
    icon: 'brain',
    hint: 'Claude decides when and how much to think',
  },
};

export const PERMISSIONS = [
  { id: 'default', label: 'Interactive', icon: 'hand', hint: 'Approve every action' },
  { id: 'acceptEdits', label: 'Auto-Edits', icon: 'pencil', hint: 'Edits applied, commands ask' },
  { id: 'auto', label: 'Auto', icon: 'bot', hint: 'The agent decides what needs approval', tone: 'warn' },
  { id: 'yolo', label: 'Unattended', icon: 'zap', hint: 'Runs without prompts', tone: 'warn' },
];
export const permission = (id) => PERMISSIONS.find((mode) => mode.id === id);

export const providers = (proxy) => [PROVIDERS.codex, PROVIDERS.claude, ...(proxy ? [PROVIDERS.proxy] : [])];

/** The daemon's clamp: the level itself, else the next one below that the model has. */
export function clampEffort(level, efforts) {
  if (efforts.length === 0) return null;
  if (efforts.includes(level)) return level;
  const below = efforts.filter((effort) => RANK.indexOf(effort) <= RANK.indexOf(level));
  return below.at(-1) ?? efforts[0];
}
