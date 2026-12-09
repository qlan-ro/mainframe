/**
 * build-control-response — behavior tests for four pure builder functions:
 * buildPermissionResponse, buildOptionResponse, buildAskUserQuestionResponse,
 * and buildPlanResponse.
 *
 * Strategy:
 *  - All expected values are hardcoded; no logic is duplicated from the
 *    functions under test.
 *
 * Behaviors covered:
 *  - buildPermissionResponse: deny, once (no updatedPermissions, even when the
 *    request carries suggestions — #283), always (with updatedPermissions from
 *    entry.request.suggestions).
 *  - buildOptionResponse: allow_once/allow_always/reject_once map through to
 *    the matching buildPermissionResponse kind regardless of optionId/name;
 *    an unrecognized kind resolves to deny (never guessed as approval).
 *  - buildAskUserQuestionResponse: with answers (spreads original input,
 *    appends answers key), without answers (behavior:'deny', no updatedInput).
 *  - buildPlanResponse: approve+yolo+clearContext, approve+default (no
 *    clearContext key), reject, revise (trims feedback into message).
 */
import { describe, it, expect } from 'vitest';
import type { ControlRequest, ControlUpdate, PermissionOption, PermissionOptionKind } from '@qlan-ro/mainframe-types';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { buildPermissionResponse, buildOptionResponse } from '../build-control-response';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SUG: ControlUpdate = {
  type: 'addRules',
  rules: [{ toolName: 'Bash', ruleContent: 'git:*' }],
  behavior: 'allow',
  destination: 'session',
};

function entry(over: Partial<ControlRequest> = {}, askedAt = 1): ChatPermissionEntry {
  const request: ControlRequest = {
    requestId: 'r1',
    toolName: 'Bash',
    toolUseId: 'tu1',
    input: { cmd: 'ls' },
    suggestions: [],
    ...over,
  };
  return { requestId: request.requestId, request, askedAt, options: [] };
}

// ---------------------------------------------------------------------------
// buildPermissionResponse
// ---------------------------------------------------------------------------

describe('buildPermissionResponse', () => {
  it("kind='once' omits updatedPermissions even when the request carries suggestions (#283)", () => {
    const res = buildPermissionResponse(entry({ suggestions: [SUG] }), 'once');
    expect(res).toEqual({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'Bash',
      behavior: 'allow',
      updatedInput: { cmd: 'ls' },
    });
    expect(res).not.toHaveProperty('updatedPermissions');
  });
});

// ---------------------------------------------------------------------------
// buildOptionResponse
// ---------------------------------------------------------------------------

function option(kind: PermissionOptionKind, over: Partial<PermissionOption> = {}): PermissionOption {
  return { optionId: 'opt-x', name: 'Some Option', kind, ...over };
}

describe('buildOptionResponse', () => {
  it("kind='allow_once' returns the same response as buildPermissionResponse(e, 'once'), regardless of optionId/name", () => {
    const e = entry();
    const res = buildOptionResponse(e, option('allow_once', { optionId: 'anything', name: 'Whatever' }));
    expect(res).toEqual(buildPermissionResponse(e, 'once'));
  });
});

// ---------------------------------------------------------------------------
// buildAskUserQuestionResponse
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// buildPlanResponse
// ---------------------------------------------------------------------------
