import { expect, it } from 'vitest';
import { matchCommandInvocation, publishCommands } from '../command-registry';

it('matches a published command that opens the draft, with or without input', () => {
  const launch = { name: 'launch-config', source: 'mainframe' };
  expect(matchCommandInvocation('/launch-config')).toBeNull();
  publishCommands([{ ...launch, description: 'Generate .mainframe/launch.json for this project' }]);
  const matches = {
    '/launch-config': launch,
    // The picker inserts a trailing space.
    '/launch-config ': launch,
    '/launch-config for the api package': launch,
    '/launch-config\nfor the api': launch,
    '/launch-configx': null,
    'run /launch-config for me': null,
    ' /launch-config': null,
    '/nope': null,
    '/': null,
    hello: null,
  };
  const actual = Object.keys(matches).map((draft) => [draft, matchCommandInvocation(draft)]);
  expect(Object.fromEntries(actual)).toEqual(matches);
});
