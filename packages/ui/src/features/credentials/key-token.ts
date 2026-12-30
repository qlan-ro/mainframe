/** How a message names a saved credential: `@key:Postbox`, or `@key:"Staging API"`. The agent reads the same words. */
const BARE = /^[\w-]+$/;

export const KEY_TOKEN = String.raw`@key:(?:"[^"\n]+"|[\w-]+)`;
const PREFIX = '@key:';

export const isKeyToken = (token: string) => token.startsWith(PREFIX);

export function keyToken(name: string): string {
  if (BARE.test(name)) return PREFIX + name;
  return name.includes('"') ? name : `${PREFIX}"${name}"`;
}

export const nameInToken = (token: string) => token.slice(PREFIX.length).replace(/^"(.*)"$/, '$1');
