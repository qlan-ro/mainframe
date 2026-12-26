// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { expect, it, onTestFinished } from 'vitest';
import { useInputLevel } from '../platform/input-level';
import { VoiceLines } from '../VoiceLines';

it('grows its lines with what the microphone hears', () => {
  onTestFinished(() => useInputLevel.setState({ reading: undefined }));
  render(<VoiceLines />);
  const tallest = (level: number) => {
    act(() => useInputLevel.setState({ reading: { level, silent: false, name: 'Headset' } }));
    const lines = [...screen.getByTestId('voice-lines').children] as SVGElement[];
    return Math.max(...lines.map((line) => Number(line.style.getPropertyValue('--voice-line'))));
  };
  const [quiet, spoken, loud] = [0, 0.02, 0.1].map(tallest) as [number, number, number];
  expect(quiet).toBeLessThan(spoken);
  expect(spoken).toBeLessThan(loud);
});
