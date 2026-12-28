import { fireEvent, screen } from '@testing-library/react';

export const group = (name: string) => screen.getByRole('combobox', { name });
export function options(name: string) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
  fireEvent.keyDown(group(name), { key: 'Enter' });
  return screen.getAllByRole('option');
}
export function pick(name: string, option: string) {
  options(name);
  return screen.getByRole('option', { name: option });
}
