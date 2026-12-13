// Assertions that name the protocol rule they enforce, so a failure reads as
// a conformance finding rather than a stack trace.

export class ConformanceError extends Error {
  constructor(rule, detail) {
    super(`${rule}${detail ? `\n${detail}` : ''}`);
    this.rule = rule;
  }
}

/** A method the scenario needs only to reach its own checks answered `-32601`. */
export class BlockedError extends ConformanceError {
  constructor(method, rule) {
    super(`Blocked: ${method} is not implemented (-32601), so the scenario never reached its own checks`, rule);
    this.blockedBy = method;
  }
}

/** Like `expectResult`, but a `-32601` from a prerequisite method blocks the scenario instead of failing it. */
export function expectPrerequisite(response, method, rule) {
  if (response?.error?.code === -32601) throw new BlockedError(method, `(step: ${rule})`);
  return expectResult(response, rule);
}

export function check(condition, rule, detail) {
  if (!condition) throw new ConformanceError(rule, typeof detail === 'function' ? detail() : detail);
}

const show = (value) => JSON.stringify(value)?.slice(0, 400);

/** The result of a successful response, or a failure naming the rule. */
export function expectResult(response, rule) {
  check(response && 'result' in response, rule, () => `expected a result, got ${show(response)}`);
  return response.result;
}

/** An error response with `code`; `sessionId` also checks `error.data.sessionId`. */
export function expectError(response, code, rule, { sessionId } = {}) {
  check(response && 'error' in response, rule, () => `expected error ${code}, got ${show(response)}`);
  check(response.error.code === code, rule, () => `expected error code ${code}, got ${show(response.error)}`);
  if (sessionId !== undefined) {
    check(
      response.error.data?.sessionId === sessionId,
      rule,
      () => `expected error.data.sessionId ${show(sessionId)}, got ${show(response.error.data)}`,
    );
  }
  return response.error;
}

/** Success, or `-32002` where the spec says to treat it as success (close and delete). */
export function expectSuccessOrNotFound(response, rule) {
  const ok = response && ('result' in response || response.error?.code === -32002);
  check(ok, rule, () => `expected success or -32002, got ${show(response)}`);
}

export function expectEqual(actual, expected, rule) {
  check(
    JSON.stringify(actual) === JSON.stringify(expected),
    rule,
    () => `expected ${show(expected)}, got ${show(actual)}`,
  );
}

/** Text of a content block or block array, joined in order. */
export function textOf(content) {
  const blocks = Array.isArray(content) ? content : content ? [content] : [];
  return blocks
    .filter((block) => block?.type === 'text')
    .map((block) => block.text)
    .join('');
}

/** Ends the scenario with every schema or framing violation the peers recorded. */
export function expectNoViolations(peers) {
  const found = peers.flatMap((peer) => peer.violations.map((violation) => `${peer.label}: ${violation}`));
  check(found.length === 0, 'Every agent frame matches the pinned schema and JSON-RPC framing', found.join('\n'));
}
