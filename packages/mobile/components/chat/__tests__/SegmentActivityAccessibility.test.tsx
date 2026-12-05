import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SegmentActivityAccessibility } from '../SegmentActivityAccessibility';
import type { SegmentActivity } from '../../../lib/acp/segment-activity';

const segment: SegmentActivity = { itemId: 'item/a', key: '["item/a",0]', origin: 'replay', streaming: true };
const id = `assistant-segment-activity-${encodeURIComponent(segment.key)}`;

it('exposes busy and accessible membership on an empty labelled target with nonzero transparent bounds', () => {
  render(<SegmentActivityAccessibility segment={segment} text="## **Heading** [docs](https://example.com)" />);
  const target = screen.getByTestId(id);
  expect(target).toHaveAttribute('data-accessible', 'true');
  expect(target).toHaveAttribute('data-accessibility-role', 'text');
  expect(target).toHaveAttribute('data-accessibility-label', 'Text activity: Heading docs');
  expect(target).toHaveAttribute('data-accessibility-busy', 'true');
  expect(target).toHaveAttribute('data-pointer-events', 'none');
  expect(target).toBeEmptyDOMElement();
  expect(target).toHaveStyle({ position: 'absolute', width: '16px', height: '16px', left: '0px', top: '0px' });
  expect(target.style.opacity).toBe('');
  expect(target.style.display).not.toBe('none');
  expect(target.style.backgroundColor).toBe('transparent');
});

it('keeps the target mounted with busy false and places nested activity in the leading indent', () => {
  const view = render(<SegmentActivityAccessibility segment={segment} text="stream" inset={false} />);
  const target = screen.getByTestId(id);
  view.rerender(
    <SegmentActivityAccessibility segment={{ ...segment, streaming: false }} text="stream settled" inset={false} />,
  );
  expect(screen.getByTestId(id)).toBe(target);
  expect(target).toHaveAttribute('data-accessibility-busy', 'false');
  expect(target).toHaveStyle({ left: '-16px' });
});

it('bounds the plain-text excerpt and has an explicit fallback for empty text', () => {
  const view = render(<SegmentActivityAccessibility segment={segment} text={'a'.repeat(120)} />);
  expect(screen.getByTestId(id)).toHaveAttribute('data-accessibility-label', `Text activity: ${'a'.repeat(80)}…`);
  view.rerender(<SegmentActivityAccessibility segment={segment} text="  " />);
  expect(screen.getByTestId(id)).toHaveAttribute('data-accessibility-label', 'Text activity');
});
