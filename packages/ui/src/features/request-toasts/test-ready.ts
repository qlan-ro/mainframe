import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
export async function ready(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button.closest('[inert]')).toBeNull());
  return button;
}
