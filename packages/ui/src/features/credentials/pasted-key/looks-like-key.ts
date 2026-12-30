/** Finds text that is surely a key: shapes only a service hands out. A hash, a UUID or ordinary code is none of them. */

/** Prefixes of services. Each needs the length its real keys have, so a word that starts alike stays text. */
const PREFIXED = [
  String.raw`sk-(?:ant|proj|svcacct|admin|or-v1)-[\w-]{20,}`,
  String.raw`sk-[A-Za-z0-9]{32,}`,
  String.raw`(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}`,
  String.raw`whsec_[A-Za-z0-9+/=]{24,}`,
  String.raw`gh[pousr]_[A-Za-z0-9]{36,}`,
  String.raw`github_pat_\w{50,}`,
  String.raw`glpat-[\w-]{20,}`,
  String.raw`xox[abeoprs]-[\w-]{20,}`,
  String.raw`xapp-[\w-]{30,}`,
  String.raw`(?:AKIA|ASIA)[A-Z0-9]{16}`,
  String.raw`AIza[\w-]{35}`,
  String.raw`ya29\.[\w-]{30,}`,
  String.raw`GOCSPX-[\w-]{28}`,
  String.raw`npm_[A-Za-z0-9]{36}`,
  String.raw`pypi-[\w-]{50,}`,
  String.raw`hf_[A-Za-z0-9]{30,}`,
  String.raw`gsk_[A-Za-z0-9]{40,}`,
  String.raw`xai-[A-Za-z0-9]{40,}`,
  String.raw`SG\.[\w-]{16,}\.[\w-]{30,}`,
  String.raw`dop_v1_[a-f0-9]{64}`,
  String.raw`shp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}`,
  String.raw`lin_api_[A-Za-z0-9]{32,}`,
  String.raw`dapi[a-f0-9]{32}`,
  String.raw`tskey-[a-z]+-[\w-]{20,}`,
  String.raw`AGE-SECRET-KEY-1[A-Z0-9]{50,}`,
  // A signed token (JWT): its first two parts are JSON.
  String.raw`eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{20,}`,
];
const PREFIXED_RE = new RegExp(String.raw`(?<![\w-])(?:${PREFIXED.join('|')})(?!\w)`, 'g');

const PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----\s*[\w+/=:\s-]{64,}/;

/** `https://name:password@host`, and the same for a database. */
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:([^\s/@]{8,})@([^\s/:?#]+)/gi;
const LOCAL = /^(?:localhost|127\.|0\.0\.0\.0|\[|db$|postgres$|mysql$|redis$)/i;

/** One line that names its value a key: `POSTBOX_KEY=…`, `Authorization: Bearer …`. */
const NAMED =
  /^\s*(?:export\s+)?(?:[\w.-]*(?:key|token|secret|password)|authorization)["']?\s*[:=]\s*(?:bearer\s+|basic\s+)?["']?([\w+/=.~-]{20,})["']?[;,]?\s*$/i;

const PLACEHOLDER = /x{5,}|example|your|placeholder|changeme|redacted|\.{3}|(.)\1{7,}/i;

/** Many different characters, as chance gives them: not a word, a repeated letter or a sample. */
const random = (value: string) => new Set(value).size >= 10 && !PLACEHOLDER.test(value);

/** Letters in both cases and digits. A hash has one case, a name or a path rarely has digits throughout. */
const mixed = (value: string) =>
  /[a-z]/.test(value) && /[A-Z]/.test(value) && (value.match(/\d/g)?.length ?? 0) >= 3 && !/[./]\w+[./]/.test(value);

export function looksLikeKey(text: string): boolean {
  if (PRIVATE_KEY.test(text)) return true;
  for (const [key] of text.matchAll(PREFIXED_RE)) if (random(key)) return true;
  for (const [, password, host] of text.matchAll(ADDRESS))
    if (!LOCAL.test(host!) && !PLACEHOLDER.test(password!) && !/^[$<{*%]|^password/i.test(password!)) return true;
  const named = NAMED.exec(text)?.[1];
  return named !== undefined && random(named) && mixed(named);
}
