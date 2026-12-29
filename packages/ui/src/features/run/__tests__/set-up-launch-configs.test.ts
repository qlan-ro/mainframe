import { expect, it } from 'vitest';
import { withLaunchCommand } from '../use-set-up-launch-configs';

it.each([
  ['', '/launch-config'],
  ['for the api', '/launch-config for the api'],
  ['/launch-config web', '/launch-config web'],
])('puts the command before what was typed: %j', (typed, next) => {
  expect(withLaunchCommand(typed)).toBe(next);
});
