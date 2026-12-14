const DOMAIN = 'mainframe.acp.prompt';

/**
 * The message id the daemon gives a prompt sent under `key` in `sessionId`
 * (`keyed_message_id` in `acp_ws/prompts/admit.rs`): the first 16 bytes of a
 * SHA-256 over the domain, session and key, as a version-8 UUID.
 */
export async function keyedMessageId(sessionId: string, key: string): Promise<string> {
  const input = new TextEncoder().encode(`${DOMAIN}\0${sessionId}\0${key}`);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input), 0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
