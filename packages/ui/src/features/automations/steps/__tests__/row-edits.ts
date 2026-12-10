import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/** A `data-testid` to click, or one to clear/type into. */
export type Edit = string | { into: string; type: string };

/** Performs each edit in order, on elements under the `cfg-` prefix. */
export async function perform(user: ReturnType<typeof userEvent.setup>, edits: Edit[]) {
  for (const edit of edits) {
    if (typeof edit === 'string') await user.click(await screen.findByTestId(`cfg-${edit}`));
    else await user.type(await screen.findByTestId(`cfg-${edit.into}`), edit.type);
  }
}
