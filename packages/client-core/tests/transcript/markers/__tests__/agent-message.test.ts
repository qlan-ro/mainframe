import { describe, it, expect } from 'vitest';
import { parseAgentMessage, parseAgentText, parseTaskResults } from '../../../../src/transcript/markers/agent-message';

const AGENT = '<mainframe-agent-message from="chat_1" kind="send">\nReview the diff\n</mainframe-agent-message>';
const RESULT_A =
  '<mainframe-task-result task="task_a" chat="child_a" status="completed">\nAll good\n</mainframe-task-result>';
const RESULT_B =
  '<mainframe-task-result task="task_b" chat="child_b" status="failed" effort="high">\nBoom\n</mainframe-task-result>';
const SINGLE_A = '<mainframe-task-result task="task_a" chat="child_a" status="completed">OK</mainframe-task-result>';
const SINGLE_B = '<mainframe-task-result task="task_b" chat="child_b" status="completed">Done</mainframe-task-result>';
const TRAILING_CLOSE =
  '<mainframe-task-result task="task_a" chat="child_a" status="completed">\nOK</mainframe-task-result>';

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
    ['a single-line block', `Before:\n${SINGLE_A}\nAfter.`],
    ['single-line blocks within a line', `See ${SINGLE_A}${SINGLE_B}`],
    ['a block after inline prose', `Example: ${RESULT_A}\nAfter.`],
    ['adjacent blocks after inline prose', `Example: ${RESULT_A}${RESULT_B}\nAfter.`],
    ['an indented block within punctuation', `Items:\n  - (${RESULT_A}).`],
    ['an opening tag in a code span', 'Emit `<mainframe-task-result task="t" chat="c" status="completed">` first.'],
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

  it('names the automation whose run came back, and only from the daemon’s own words', () => {
    const run = (task: string, body: string) =>
      parseTaskResults(
        `<mainframe-task-result task="${task}" chat="c" status="failed">${body}</mainframe-task-result>`,
      )![0];
    const said = 'Your automation "Say "hi"" failed. Tell the user what matters in it.\n\nNo network.';
    expect(run('report_run_1', said)).toMatchObject({ automation: 'Say "hi"', body: 'No network.' });
    expect(run('task_1', said)).toEqual({ taskId: 'task_1', chatId: 'c', status: 'failed', body: said });
  });

  it('reads single-line results', () => {
    const single = '<mainframe-task-result task="t" chat="c" status="completed">done</mainframe-task-result>';
    expect(parseTaskResults(`${single}\n\n${single}`)).toEqual([
      { taskId: 't', chatId: 'c', status: 'completed', body: 'done' },
      { taskId: 't', chatId: 'c', status: 'completed', body: 'done' },
    ]);
  });

  it.each([
    ['plain', 'plain'],
    ['leading prose', `Why is this raw?\n${RESULT_A}`],
    ['trailing prose', `${RESULT_A}\nalso this`],
    ['prose quoting a closing tag', `${RESULT_A}\n\nWhy does this show </mainframe-task-result> raw?`],
    ['prose between results', `${RESULT_A}\nWhy are these different?\n${RESULT_B}`],
    ['prose between results on one line', `${RESULT_A} Why? ${RESULT_B}`],
    ['prose between single-line results', `${SINGLE_A} Why? ${SINGLE_B}`],
    ['prose after a single-line result', `${SINGLE_A} Why? ${RESULT_B.replace('failed', 'completed')}`],
    ['a question after a closing tag that ends its line', `${TRAILING_CLOSE}\nWhy?\n${RESULT_B}`],
    ['an inline question after a closing tag that ends its line', `${TRAILING_CLOSE}\nWhy? ${RESULT_B}`],
    ['a question between a mid-line closing tag and a single-line result', `${TRAILING_CLOSE} Why? ${SINGLE_B}`],
    ['prose among several results', `${RESULT_A}\n\n${RESULT_B}\nAnd this one?\n\n${RESULT_A}`],
    ['prose before a stray closing tag', `${RESULT_A}\nWhy?\n</mainframe-task-result>`],
    [
      'a closing line followed by a malformed opening',
      `<mainframe-task-result task="c" chat="k" status="completed">\n</mainframe-task-result>\n<mainframe-task-result task="bad id">\n</mainframe-task-result>`,
    ],
  ])("keeps %s as the user's words", (_, text) => {
    expect(parseTaskResults(text)).toBeNull();
    expect(parseAgentText(text)).toBeNull();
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
