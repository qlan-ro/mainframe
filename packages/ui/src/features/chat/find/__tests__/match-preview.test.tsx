/** The words a result shows for a match in a drawn message. */
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { matchPreviews } from '../match-preview';

const TABLE = (
  <table>
    <tbody>
      <tr>
        <td>Name</td>
        <td>State</td>
      </tr>
      <tr>
        <td>api</td>
        <td>needle</td>
      </tr>
    </tbody>
  </table>
);

it.each([
  ['a table row, its cells apart', TABLE, 'api, needle', false],
  ['a line of code alone', <pre>{'const a = 1;\nconst needle = 2;\nrun();'}</pre>, 'const needle = 2;', true],
  ['its own sentence in a long text', <p>{'Nothing to see. '.repeat(12)}A needle here.</p>, 'A needle here.', false],
  ['a paragraph over its wrapped lines', <p>{'Threaded the\nneedle.'}</p>, 'Threaded the needle.', false],
])('quotes %s', (_what, drawn, words, code) => {
  const { container } = render(
    <div data-message-id="m" data-search-item-id="m">
      <div data-text-part>{drawn}</div>
    </div>,
  );
  const match = { messageId: 'm', itemId: 'm', partIndex: 0, charStart: 0, charEnd: 0, occurrence: 0 };
  const said = matchPreviews('needle', container, [])(match);
  expect(said.before + said.hit + said.after).toBe(words);
  expect(said.hit).toBe('needle');
  expect(said.code).toBe(code);
});

it('quotes one line of code from a reply that is not drawn', () => {
  const content = [{ type: 'text', text: 'As here:\n\n```ts\nconst a = 1;\nconst needle = 2;\n```\n' }];
  const match = { messageId: 'm', partIndex: 0, charStart: 0, charEnd: 0, occurrence: 0 };
  const said = matchPreviews('needle', null, [{ id: 'm', role: 'assistant', content } as never])(match);
  expect(said.before + said.hit + said.after).toBe('const needle = 2;');
  expect(said.code).toBe(true);
});
