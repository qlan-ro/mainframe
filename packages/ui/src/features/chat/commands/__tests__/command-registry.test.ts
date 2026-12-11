import { expect, it } from 'vitest';
import { matchCommandInvocation, publishCommands } from '../command-registry';

it('matches a draft only when it is one published command and nothing more', () => {
  const launch = { name: 'launch-config', source: 'mainframe' };
  expect(matchCommandInvocation('/launch-config')).toBeNull();
  publishCommands([
    { ...launch, description: 'Generate .mainframe/launch.json for this project' },
    { name: 'compact', description: 'Compact the conversation', source: 'claude' },
  ]);
  const matches = {
    '/launch-config': launch,
    // The picker inserts a trailing space.
    '/launch-config ': launch,
    '/compact': { name: 'compact', source: 'claude' },
    // A command replaces the draft, so the words around it would be lost.
    '/launch-config for the api package': null,
    'run /launch-config for me': null,
    '/nope': null,
    '/': null,
    hello: null,
  };
  const actual = Object.keys(matches).map((draft) => [draft, matchCommandInvocation(draft)]);
  expect(Object.fromEntries(actual)).toEqual(matches);
});
