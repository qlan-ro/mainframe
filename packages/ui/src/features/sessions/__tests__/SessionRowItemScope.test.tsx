// @vitest-environment jsdom

/**
 * A session row resolves and acts on its own thread, over a real thread list.
 *
 * `SessionRowItemScope` writes the `threadListItem` scope with `@assistant-ui/store`
 * and the row's primitives read it through `@assistant-ui/react`. A second store copy
 * in the lockfile would split that context: no type error, but this test fails.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SessionRow } from '../SessionRow';
import { list, row, rowItem, SessionRowProviders } from './session-rows-fixture';

it('draws a row only for a listed session, and selects and marks the one that was clicked', async () => {
  render(
    <SessionRowProviders>
      {['alpha', 'beta', 'vanished'].map((id) => (
        <SessionRow key={id} item={rowItem(id)} />
      ))}
    </SessionRowProviders>,
  );
  await screen.findByText('alpha');
  expect(row('beta')).toHaveTextContent('beta');
  // Resolving an id the list no longer holds throws, which an optimistic archive reaches.
  expect(row('vanished')).toBeNull();
  expect(list.mainId).not.toBe('beta');

  row('beta')!.querySelector('button')!.click();

  await waitFor(() => expect(list.mainId).toBe('beta'));
  expect(row('beta')!.dataset.active).toBe('true');
  expect(row('alpha')!.dataset.active).toBeUndefined();
});
