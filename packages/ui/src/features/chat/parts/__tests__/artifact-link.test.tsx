import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MarkdownBody } from '../markdown-text';
import { OPEN_ARTIFACT, artifactLink } from '../../../published-artifacts/artifact-link';
import { urlTransform } from '../markdown-url-transform';

it('opens pasted artifact links in the app, retaining a fixed version and excluding punctuation', () => {
  const fixed = artifactLink('northwind', 'brief', 1);
  const latest = artifactLink('northwind', 'brief');
  const links: string[] = [];
  const open = (event: Event) => {
    if (event instanceof CustomEvent) links.push(event.detail);
  };
  window.addEventListener(OPEN_ARTIFACT, open);
  try {
    render(<MarkdownBody text={`See ${fixed}. Compare [latest](${latest})`} />);
    fireEvent.click(screen.getByRole('link', { name: fixed }));
    fireEvent.click(screen.getByRole('link', { name: 'latest' }));
    expect(links).toEqual([fixed, latest]);
  } finally {
    window.removeEventListener(OPEN_ARTIFACT, open);
  }
  expect(urlTransform(fixed, 'src')).toBe('');
  expect(urlTransform(fixed + '&redirect=other', 'href')).toBe('');
});
