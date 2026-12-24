import { describe, expect, it } from 'vitest';
import { SpeechGate } from '../../src/voice/speech-gate';

describe('SpeechGate', () => {
  it('bridges pauses between words', () => {
    const gate = new SpeechGate();
    expect(gate.next(0.1, 0).speaking).toBe(true);
    expect(gate.next(0, 300).speaking).toBe(true);
    expect(gate.next(0, 700).speaking).toBe(false);
  });

  it('holds an interruption over the pauses of a real answer, until it ends', () => {
    const gate = new SpeechGate();
    gate.next(0.1, 0);
    gate.skip(100);
    // Pauses measured inside one answer of the real voice.
    for (const loudAt of [760, 1_910]) {
      gate.next(0, loudAt - 20);
      expect(gate.next(0.1, loudAt)).toEqual({ speaking: false, silenced: true });
    }
    expect(gate.next(0, 3_500)).toEqual({ speaking: false, silenced: false });
    expect(gate.next(0.1, 3_600)).toEqual({ speaking: true, silenced: false });
  });

  it('lets the next answer through when nothing was being said', () => {
    const gate = new SpeechGate();
    gate.next(0.1, 0);
    gate.skip(2_000);
    expect(gate.next(0.1, 2_100).speaking).toBe(true);
  });
});
