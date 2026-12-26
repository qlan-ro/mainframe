import { it, expect } from 'vitest';
import { pairingLink } from '../PairingSection';
it('encodes only the HTTPS origin and six-character code for the phone', () => {
  expect(pairingLink('https://worker.example:8000/path', 'Ab1234')).toBe(
    'mainframe://pair?address=https%3A%2F%2Fworker.example%3A8000&code=Ab1234',
  );
  expect(pairingLink('http://worker.example', 'Ab1234')).toBeNull();
  expect(pairingLink('https://worker.example', 'invalid')).toBeNull();
});
