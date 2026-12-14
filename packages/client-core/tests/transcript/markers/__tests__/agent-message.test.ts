import { describe, it, expect } from 'vitest';
import { parseAgentMessage, parseAgentText, parseTaskResults } from '../../../../src/transcript/markers/agent-message';

const AGENT = '<mainframe-agent-message from="chat_1" kind="send">\nReview the diff\n</mainframe-agent-message>';
const RESULT_A =
  '<mainframe-task-result task="task_a" chat="child_a" status="completed">\nAll good\n</mainframe-task-result>';
const RESULT_B =
  '<mainframe-task-result task="task_b" chat="child_b" status="failed" effort="high">\nBoom\n</mainframe-task-result>';

describe('parseAgentMessage', () => {
  it('reads the sender, the kind, and the body', () => {
    expect(parseAgentMessage(AGENT)).toEqual({ fromChatId: 'chat_1', kind: 'send', body: 'Review the diff' });
  });

  it('reads launch and task kinds', () => {
    expect(parseAgentMessage(AGENT.replace('kind="send"', 'kind="launch"'))?.kind).toBe('launch');
    expect(parseAgentMessage(AGENT.replace('kind="send"', 'kind="task"'))?.kind).toBe('task');
  });

  it('keeps a multi-line markdown body and trims the surrounding whitespace', () => {
    const text =
      '  <mainframe-agent-message from="c1" kind="task">\n# Plan\n\n- one\n- two\n</mainframe-agent-message>\n';
    expect(parseAgentMessage(text)?.body).toBe('# Plan\n\n- one\n- two');
  });

  it('ignores plain text, an unknown kind, and trailing prose', () => {
    expect(parseAgentMessage('hello')).toBeNull();
    expect(parseAgentMessage(AGENT.replace('kind="send"', 'kind="other"'))).toBeNull();
    expect(parseAgentMessage(`${AGENT}\nand more`)).toBeNull();
  });

  it('falls back to plain text for malformed markup', () => {
    expect(parseAgentMessage('<mainframe-agent-message from="chat_1" kind="send">no close')).toBeNull();
    expect(parseAgentMessage('<mainframe-agent-message kind="send">x</mainframe-agent-message>')).toBeNull();
    expect(
      parseAgentMessage('<mainframe-agent-message from="bad id" kind="send">x</mainframe-agent-message>'),
    ).toBeNull();
  });

  it('reads a dropped-send delivery notice', () => {
    const dropped =
      '<mainframe-agent-message from="chat_2" kind="dropped">\n' +
      "Your queued message to chat_2 was not delivered: chat_2's permission mode changed.\n" +
      '</mainframe-agent-message>';
    expect(parseAgentMessage(dropped)).toEqual({
      fromChatId: 'chat_2',
      kind: 'dropped',
      body: "Your queued message to chat_2 was not delivered: chat_2's permission mode changed.",
    });
  });
});

describe('parseTaskResults', () => {
  it('reads every batched result in order', () => {
    expect(parseTaskResults(`${RESULT_A}\n\n${RESULT_B}`)).toEqual([
      { taskId: 'task_a', chatId: 'child_a', status: 'completed', body: 'All good' },
      { taskId: 'task_b', chatId: 'child_b', status: 'failed', body: 'Boom' },
    ]);
  });

  it.each([
    ['a closing tag', 'The parser stopped at `</mainframe-task-result>` too early.'],
    [
      'a whole block',
      'Before:\n<mainframe-task-result task="task_q" chat="child_q" status="completed">\nold\n</mainframe-task-result>\nAfter.',
    ],
  ])('reads a result whose body quotes %s', (_, quoted) => {
    const quoting = `<mainframe-task-result task="task_c" chat="child_c" status="completed" effort="medium">\n${quoted}\n</mainframe-task-result>`;
    expect(parseTaskResults(`${quoting}\n\n${RESULT_B}`)).toEqual([
      { taskId: 'task_c', chatId: 'child_c', status: 'completed', body: quoted },
      { taskId: 'task_b', chatId: 'child_b', status: 'failed', body: 'Boom' },
    ]);
  });

  it('rejects an unterminated result', () => {
    expect(parseTaskResults('<mainframe-task-result task="t" chat="c" status="completed">\nbody')).toBeNull();
  });

  it('rejects a message that is not made only of results', () => {
    expect(parseTaskResults(`${RESULT_A}\nalso this`)).toBeNull();
    expect(parseTaskResults(`${RESULT_A}\n\nWhy does this show </mainframe-task-result> raw?`)).toBeNull();
    expect(parseTaskResults(`Why is this raw?\n${RESULT_A}`)).toBeNull();
    expect(parseTaskResults('plain')).toBeNull();
  });

  it('rejects a malformed opening tag', () => {
    expect(parseTaskResults(RESULT_A.replace('task_a', 'bad id'))).toBeNull();
    expect(parseTaskResults(RESULT_B.replace('high', 'High'))).toBeNull();
  });
});

describe('parseAgentText', () => {
  it('routes each form', () => {
    expect(parseAgentText(AGENT)?.type).toBe('agent-message');
    expect(parseAgentText(RESULT_A)?.type).toBe('task-results');
    expect(parseAgentText('just me')).toBeNull();
  });
});
