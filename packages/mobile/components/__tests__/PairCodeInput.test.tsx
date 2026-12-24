import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';
import { PairCodeInput } from '../PairCodeInput';

describe('PairCodeInput', () => {
  it('renders six boxes', () => {
    const { getAllByTestId } = render(<PairCodeInput value="" onChange={() => {}} />);
    const boxes = getAllByTestId(/^pair-code-input-box-/);
    expect(boxes).toHaveLength(6);
  });

  it('reports uppercased input via onChange', () => {
    const onChange = vi.fn();
    const { getByTestId } = render(<PairCodeInput value="" onChange={onChange} />);
    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'abc' } });
    expect(onChange).toHaveBeenCalledWith('ABC');
  });

  it('keeps the field visible to the system, or a screen reader has nothing to type into', () => {
    const { getByTestId } = render(<PairCodeInput value="" onChange={() => {}} />);
    expect(getByTestId('pair-code-input-hidden')).toBeVisible();
  });

  it('caps at 6 characters', () => {
    const onChange = vi.fn();
    const { getByTestId } = render(<PairCodeInput value="" onChange={onChange} />);
    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'abcdefghij' } });
    expect(onChange).toHaveBeenCalledWith('ABCDEF');
  });

  it('strips non-alphanumeric characters', () => {
    const onChange = vi.fn();
    const { getByTestId } = render(<PairCodeInput value="" onChange={onChange} />);
    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'a-b-c!1' } });
    expect(onChange).toHaveBeenCalledWith('ABC1');
  });

  it('fires onComplete exactly once when value reaches length 6', () => {
    const onComplete = vi.fn();
    const { rerender } = render(<PairCodeInput value="ABCDE" onChange={() => {}} onComplete={onComplete} />);
    expect(onComplete).not.toHaveBeenCalled();
    rerender(<PairCodeInput value="ABCDEF" onChange={() => {}} onComplete={onComplete} />);
    expect(onComplete).toHaveBeenCalledTimes(1);
    rerender(<PairCodeInput value="ABCDEF" onChange={() => {}} onComplete={onComplete} />);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('re-arms onComplete after value drops below length and re-fills', () => {
    const onComplete = vi.fn();
    const { rerender } = render(<PairCodeInput value="ABCDEF" onChange={() => {}} onComplete={onComplete} />);
    expect(onComplete).toHaveBeenCalledTimes(1);
    rerender(<PairCodeInput value="ABCDE" onChange={() => {}} onComplete={onComplete} />);
    rerender(<PairCodeInput value="ABCDEZ" onChange={() => {}} onComplete={onComplete} />);
    expect(onComplete).toHaveBeenCalledTimes(2);
  });
});
