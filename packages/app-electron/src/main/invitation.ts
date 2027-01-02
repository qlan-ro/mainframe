/** Cloud's token and the inviter's secret, each 32 bytes in base64. They are a one-time secret: never log them. */
const PARTS = /^#([\w-]{43})\.([\w-]{43})$/;

/** The invitation in a `mainframe:` link, rebuilt from its checked parts. */
export function invitation(address: string): string | null {
  const url = URL.parse(address);
  const parts = PARTS.exec(url?.hash ?? '');
  const plain =
    url?.protocol === 'mainframe:' &&
    url.host === 'invite' &&
    ['', '/'].includes(url.pathname) &&
    !url.search &&
    !url.username &&
    !url.password;
  return plain && parts ? `mainframe://invite#${parts[1]}.${parts[2]}` : null;
}
