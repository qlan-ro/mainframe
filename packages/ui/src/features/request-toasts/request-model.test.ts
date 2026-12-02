import { describe, expect, it } from 'vitest';
import { groupRequests, simpleQuestion } from './request-model';

describe('request toast presentation', () => {
  const request = (chatId: string, time: number) => ({ chatId, time });

  it('orders requests oldest first until four are pending', () => {
    const first = request('a', 1);
    const second = request('b', 2);
    const third = request('a', 3);
    expect(groupRequests([third, first, second])).toEqual([[first], [second], [third]]);
    const fourth = request('b', 4);
    expect(groupRequests([fourth, third, first, second])).toEqual([
      [first, third],
      [second, fourth],
    ]);
  });

  it('limits inline questions to one single-select question with choices', () => {
    const question = { question: 'Format?', options: [{ label: 'CSV' }] };
    expect(simpleQuestion([question])).toEqual(question);
    expect(simpleQuestion([{ ...question, multiSelect: true }])).toBeUndefined();
    expect(simpleQuestion([question, question])).toBeUndefined();
    expect(simpleQuestion([{ ...question, options: [] }])).toBeUndefined();
  });
});
