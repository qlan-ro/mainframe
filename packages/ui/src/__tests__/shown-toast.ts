import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

/** A toast's text once it can be seen: Sonner adds a toast hidden and shows it in a later render. */
export const shownToast = (text: string | RegExp): Promise<HTMLElement> =>
  waitFor(() => {
    const toast = screen.getByText(text);
    expect(toast).toBeVisible();
    return toast;
  });
