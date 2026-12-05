import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import { FallbackSelectableText } from '../FallbackSelectableText';
import type { SelectableRun } from '../MvSelectableText';

const baseProps = { color: '#000000', linkColor: '#0000ff' };

describe('FallbackSelectableText', () => {
  it('renders the concatenated text of every run', () => {
    const runs: SelectableRun[] = [{ text: 'Hello, ' }, { text: 'world' }];

    render(<FallbackSelectableText runs={runs} {...baseProps} />);

    expect(screen.getByText('Hello,', { exact: false })).toBeTruthy();
    expect(screen.getByText('world')).toBeTruthy();
  });

  it('applies bold styling to a bold run', () => {
    const runs: SelectableRun[] = [{ text: 'strong', bold: true }];

    render(<FallbackSelectableText runs={runs} {...baseProps} />);

    expect(screen.getByText('strong')).toHaveStyle({ fontWeight: '600' });
  });

  it('applies the Menlo font and background to a code run', () => {
    const runs: SelectableRun[] = [{ text: 'const x = 1', code: true }];

    render(<FallbackSelectableText runs={runs} {...baseProps} codeBackground="#eeeeee" />);

    expect(screen.getByText('const x = 1')).toHaveStyle({
      fontFamily: 'Menlo',
      backgroundColor: '#eeeeee',
    });
  });

  it('calls onLinkPress with the run link when a link run is pressed', () => {
    const onLinkPress = vi.fn();
    const runs: SelectableRun[] = [{ text: 'click me', link: 'https://example.com' }];

    render(<FallbackSelectableText runs={runs} {...baseProps} onLinkPress={onLinkPress} />);
    fireEvent.click(screen.getByText('click me'));

    expect(onLinkPress).toHaveBeenCalledTimes(1);
    expect(onLinkPress).toHaveBeenCalledWith('https://example.com');
  });

  it('gives a non-link run no press handler', () => {
    const onLinkPress = vi.fn();
    const runs: SelectableRun[] = [{ text: 'plain text' }];

    render(<FallbackSelectableText runs={runs} {...baseProps} onLinkPress={onLinkPress} />);
    fireEvent.click(screen.getByText('plain text'));

    expect(onLinkPress).not.toHaveBeenCalled();
  });

  it('shows a list marker without its tab and indents a nested paragraph with figure spaces', () => {
    const runs: SelectableRun[] = [
      { text: '\u2022\t', marker: true, firstIndent: 24, indent: 48 },
      { text: 'nested', firstIndent: 24, indent: 48 },
    ];

    const { container } = render(<FallbackSelectableText runs={runs} {...baseProps} markerColor="#999999" />);

    expect(container.textContent).toMatch(/^\u2007+\u2022 nested$/);
  });

  it('upper-cases a run flagged upper and applies a per-run color', () => {
    const runs: SelectableRun[] = [{ text: 'name', upper: true, color: '#ff0000' }];

    render(<FallbackSelectableText runs={runs} {...baseProps} />);

    expect(screen.getByText('NAME')).toHaveStyle({ color: '#ff0000' });
  });
});
