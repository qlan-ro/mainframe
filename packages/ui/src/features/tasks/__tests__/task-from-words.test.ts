import { expect, it } from 'vitest';
import { taskFields } from '../task-from-words';

it('keeps all of a long selection in the details when the title can’t hold it', () => {
  const text = `the statement ${'has another total '.repeat(10)}at the end`;
  const { title, body } = taskFields({ text });
  expect(title.startsWith('The statement')).toBe(true);
  expect(text.split(' ')).toContain(title.slice(0, -1).split(' ').pop());
  expect(title.length).toBeLessThanOrEqual(121);
  expect(body).toBe(text);
  expect(taskFields({ text: 'first\n\nsecond' })).toEqual({ title: 'First second', body: 'first\n\nsecond' });
});
