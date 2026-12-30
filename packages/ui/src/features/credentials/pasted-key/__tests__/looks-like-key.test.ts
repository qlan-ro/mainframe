/** Which pasted text is held back as a key. Every value is made up. */
import { expect, it } from 'vitest';
import { looksLikeKey } from '../looks-like-key';

/** Split, so that no scanner takes a made-up value for a real one. */
const made = (...parts: string[]) => parts.join('');
const BODY = 'q7Rk2Vw9Zt4Lm8Xc1Bn6Hs3Jd5Fg0PyAeUo';

it.each([
  ['an OpenAI key', made('sk-', 'proj-', BODY)],
  ['an Anthropic key', made('sk-', 'ant-api03-', BODY)],
  ['a Stripe key', made('sk_', 'live_', BODY)],
  ['a GitHub token', made('ghp_', BODY, 'x1')],
  ['a Slack token', made('xoxb-', '2847561930-', BODY)],
  ['a key inside a sentence', `Use ${made('sk_', 'test_', BODY)} for now.`],
  ['a key among the lines of a file', `PORT=3000\nNPM=${made('npm_', BODY, 'k')}\nDEBUG=1`],
  ['a signed token', made('eyJ', 'hbGciOiJIUzI1NiJ9.', 'eyJ', 'zdWIiOiI0MiJ9abc.', BODY)],
  ['a private key', made('-----BEGIN OPENSSH ', 'PRIVATE KEY-----\n', BODY, BODY, '\n')],
  ['an address with a password', 'postgres://ledger:kV93hsQpt2@db.postbox.example/ledger'],
  ['a line that names its value a key', `POSTBOX_KEY=${BODY}`],
  ['a header', `Authorization: Bearer ${BODY}`],
])('holds back %s', (_case, text) => {
  expect(looksLikeKey(text)).toBe(true);
});

it.each([
  ['a commit hash', '3f2a9c1be07d4c55a8e6b1d90f7723c4be5a6d18'],
  ['a SHA-256 checksum', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['a UUID', '7d444840-9dc0-11d1-b245-5ffdce74fad2'],
  ['a file path', '/srv/ledger/src/api/v2/tokenRefresh3Handler.ts'],
  ['a URL', 'https://api.postbox.example/v1/messages?id=kV93hsQpt2kV93hsQpt2'],
  ['a URL with a port', 'http://localhost:5173/settings'],
  ['a local database', 'postgres://postgres:postgres1@localhost:5432/ledger'],
  ['a key read by code', 'const apiKey = process.env.POSTBOX_KEY;'],
  ['a call that takes a token', 'token: refreshTokenFromSession2024(user.id)'],
  ['a cache key', 'cacheKey = "ledger-invoices-2026-overview-page"'],
  ['a hash under a key name', 'cache_key: 3f2a9c1be07d4c55a8e6b1d90f7723c4be5a6d18'],
  ['a placeholder', made('sk-', 'proj-', 'xxxxxxxxxxxxxxxxxxxxxxxxxxxx')],
  ['a sample key', made('AKIA', 'IOSFODNN7EXAMPLE')],
  ['a name that starts like a key', 'sk-learn-compatible-transformer-pipeline'],
  ['a public key', made('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI', BODY)],
  ['a lockfile line', 'integrity sha512-q7Rk2Vw9Zt4Lm8Xc1Bn6Hs3Jd5Fg0PyAeUoq7Rk2Vw9Zt4Lm8Xc1Bn6Hs3J=='],
])('leaves %s alone', (_case, text) => {
  expect(looksLikeKey(text)).toBe(false);
});
