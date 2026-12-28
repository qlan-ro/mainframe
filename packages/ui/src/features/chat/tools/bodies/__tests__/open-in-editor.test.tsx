import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, onTestFinished } from 'vitest';
import { onSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';
import { SnippetBlock } from '../../../messages/code-snippet';
import { CodeBody } from '../CodeBody';
import { DiffBody } from '../DiffBody';

const path = 'report.html';
const first = { line: 0, character: 0 };

it.each([
  {
    name: 'read',
    body: <CodeBody id="r" path={path} lines={[{ number: 1, text: 'hello' }]} testId="read" />,
    position: first,
  },
  { name: 'review', body: <SnippetBlock id="s" path={path} start={1} lines={['hello']} />, position: first },
  { name: 'empty diff', body: <DiffBody id="d" path={path} hunks={[]} testId="diff" />, position: {} },
])('requests source for $name', ({ body, position }) => {
  if (body.type === DiffBody) {
    document.documentElement.dataset.transcriptDensity = 'touch';
    onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  }
  const events: SurfaceIntent[] = [];
  const unsubscribe = onSurfaceIntent((intent) => events.push(intent));
  try {
    render(body);
    fireEvent.click(screen.getByRole('button', { name: 'Open in editor' }));
    expect(events).toContainEqual({ type: 'open-file', path, source: true, ...position });
  } finally {
    unsubscribe();
  }
});
