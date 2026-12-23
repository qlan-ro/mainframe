import { describe, expect, it } from 'vitest';
import { SpeechGate } from '../../src/voice/speech-gate';

describe('SpeechGate', () => {
  it('bridges pauses between words and holds an interruption until the utterance ends', () => {
    const gate = new SpeechGate();
    expect(gate.next(0.1, 0).speaking).toBe(true);
    expect(gate.next(0, 300).speaking).toBe(true);
    gate.skip(300);
    expect(gate.next(0.1, 400)).toEqual({ speaking: false, silenced: true });
    expect(gate.next(0, 1_100)).toEqual({ speaking: false, silenced: false });
    expect(gate.next(0.1, 1_200)).toEqual({ speaking: true, silenced: false });
  });
});
