// What a scenario gets: connections to the agent under test, the fixture
// directories, and helpers for the standard steps. Nothing here knows about
// Mainframe beyond the transport URL.

import { randomUUID } from 'node:crypto';
import { check, expectPrerequisite, expectResult } from './expect.mjs';
import { AcpPeer } from './peer.mjs';

export const CLIENT_INFO = { name: 'acp-conformance-smoke', title: 'ACP conformance smoke driver', version: '1.0.0' };

export class ScenarioContext {
  /**
   * @param {object} target `{ url, headers?, cwd, otherCwd, expectedReply?, pairing? }`
   * @param {object} options `{ protocol, profile, enhancements, connect, timeoutMs }`
   */
  constructor(target, { protocol, profile = 'baseline', enhancements = null, connect, timeoutMs = 10_000 }) {
    this.target = target;
    this.protocol = protocol;
    this.profile = profile;
    this.enhancements = enhancements;
    this.connectTransport = connect;
    this.timeoutMs = timeoutMs;
    this.peers = [];
    this.inits = new Map();
  }

  /** A connected, uninitialized client; `options` go to the peer (`holdRequests`, `forms`). */
  async open(label = `conn${this.peers.length + 1}`, options = {}) {
    const transport = await this.connectTransport(this.target.url, { headers: this.target.headers ?? {} });
    const peer = new AcpPeer(transport, this.protocol, { label, defaultTimeoutMs: this.timeoutMs, ...options });
    this.peers.push(peer);
    return peer;
  }

  /**
   * `initialize` params a plain client sends: the standard `capabilities` a
   * scenario names, plus the opt-in `_meta` in the enhanced profile.
   */
  initParams(protocolVersion = 2, capabilities = {}) {
    const params = { protocolVersion, capabilities: structuredClone(capabilities), info: CLIENT_INFO };
    if (this.profile === 'enhanced')
      Object.assign(params.capabilities, structuredClone(this.enhancements.clientCapabilities));
    return params;
  }

  /**
   * A client that completed `initialize`; returns the peer and the agent's result.
   * `capabilities` are standard client capabilities; `holdRequests` leaves agent requests to the scenario.
   */
  async connect(label, { capabilities = {}, holdRequests = false } = {}) {
    const forms = Boolean(capabilities.elicitation?.form);
    const peer = await this.open(label, { holdRequests, forms });
    const init = expectResult(
      await peer.call('initialize', this.initParams(2, capabilities)),
      'initialize v2 succeeds',
    );
    this.inits.set(peer, init);
    return { peer, init };
  }

  /** Creates a session on `peer` in a registered project root and returns the full `session/new` result. */
  async newSession(peer, cwd = this.target.cwd) {
    const result = expectPrerequisite(
      await peer.call('session/new', { cwd, mcpServers: [] }),
      'session/new',
      'session/new in a registered project root with no MCP servers succeeds',
    );
    check(typeof result.sessionId === 'string' && result.sessionId, 'session/new returns a sessionId');
    return result;
  }

  /** Sends a text prompt; returns the request handle and the key it used. */
  prompt(peer, sessionId, text, { key = randomUUID(), prompt } = {}) {
    const blocks = prompt ?? [{ type: 'text', text }];
    const handle = peer.request('session/prompt', { sessionId, prompt: blocks, idempotencyKey: key });
    return { ...handle, key, text };
  }

  /** The next `state_update` matching `state` (and `stopReason` if given) from `from` on. */
  async waitState(peer, sessionId, state, { from = 0, stopReason, timeoutMs = this.timeoutMs } = {}) {
    const label = `state_update ${state}${stopReason ? ` (${stopReason})` : ''} on ${sessionId}`;
    const message = await peer.waitFor(
      (m) =>
        m.method === 'session/update' &&
        m.params?.sessionId === sessionId &&
        m.params.update?.sessionUpdate === 'state_update' &&
        m.params.update.state === state &&
        (stopReason === undefined || m.params.update.stopReason === stopReason),
      { from, timeoutMs, label },
    );
    return message.params.update;
  }

  /** Resolves once the user message `messageId` has been reported on `peer`. */
  waitUserMessage(peer, sessionId, messageId, { from = 0 } = {}) {
    return peer.waitFor(
      (m) =>
        m.method === 'session/update' &&
        m.params?.sessionId === sessionId &&
        ['user_message', 'user_message_chunk'].includes(m.params.update?.sessionUpdate) &&
        m.params.update.messageId === messageId,
      { from, label: `user message ${messageId}` },
    );
  }

  /** Namespaces the agent advertised under any `_meta` of its initialize result. */
  advertisedNamespaces(peer) {
    const names = new Set();
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === '_meta' && value && typeof value === 'object') Object.keys(value).forEach((k) => names.add(k));
        walk(value);
      }
    };
    walk(this.inits.get(peer));
    return names;
  }

  close() {
    for (const peer of this.peers) peer.close();
  }
}
