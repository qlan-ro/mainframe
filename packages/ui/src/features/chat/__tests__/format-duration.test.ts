import { expect, it } from 'vitest';
import { formatElapsedSeconds } from '../format-duration';

it('reads out elapsed time in seconds, minutes or hours, padded so that a ticking readout keeps its width', () => {
  const readouts = {
    '-5': '0s',
    0: '0s',
    9: '9s',
    59: '59s',
    60: '1m 00s',
    65: '1m 05s',
    600: '10m 00s',
    3599: '59m 59s',
    3600: '1h 00m',
    3725: '1h 02m',
    7380: '2h 03m',
  };
  const actual = Object.keys(readouts).map((seconds) => [seconds, formatElapsedSeconds(Number(seconds))]);
  expect(Object.fromEntries(actual)).toEqual(readouts);
});
