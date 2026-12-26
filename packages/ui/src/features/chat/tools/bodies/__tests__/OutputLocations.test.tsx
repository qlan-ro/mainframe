import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OutputLocations } from '../OutputLocations';

const openFile = vi.hoisted(() => vi.fn());
vi.mock('../../chat-tool-context', () => ({ useOpenFile: () => ({ openFile }) }));

it.each([
  ['an address', 'Listening on 127.0.0.1:5173'],
  ['a version', 'node 22.4:1'],
])('leaves %s as text', (_name, text) => {
  render(<OutputLocations text={text} />);
  expect(screen.queryByTestId('chat-output-location')).toBeNull();
});

it.each([
  ['src/app.ts:12:3', 'src/app.ts', 11, 2],
  ['main.7z:4', 'main.7z', 3, 0],
])('opens %s where it points', (text, path, line, character) => {
  render(<OutputLocations text={`error at ${text}`} />);
  fireEvent.click(screen.getByRole('link', { name: text }));
  expect(openFile).toHaveBeenLastCalledWith(path, { line, character });
});
