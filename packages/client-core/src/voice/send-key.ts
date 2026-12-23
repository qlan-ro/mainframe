/** A shared bot takes request ids of up to 128 letters, digits, `-` and `_`. */
const MAX_KEY = 128;

/** Reversible, so two ids never share an encoding: anything but a letter, digit or `_` becomes `-hex-`. */
function encode(id: string): string {
  return Array.from(id, (char) => (/[A-Za-z0-9_]/.test(char) ? char : `-${char.codePointAt(0)!.toString(16)}-`)).join(
    '',
  );
}

/** FNV-1a over four differently seeded lanes: 128 bits, for ids too long to spell out. */
function digest(text: string): string {
  const lanes = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    for (let lane = 0; lane < lanes.length; lane++) lanes[lane] = Math.imul(lanes[lane]! ^ (code + lane), 0x01000193);
  }
  return lanes.map((lane) => (lane >>> 0).toString(16).padStart(8, '0')).join('');
}

/**
 * The idempotency key of the message one delegation sends. Always the same for the same two ids, so a
 * repeated event or a retry reaches the chat's own duplicate check instead of making a second message.
 */
export function voiceSendKey(sessionId: string, delegationId: string): string {
  const session = encode(sessionId);
  const key = `voice-${session.length}-${session}-${encode(delegationId)}`;
  return key.length <= MAX_KEY ? key : `voice-h-${digest(key)}`;
}
