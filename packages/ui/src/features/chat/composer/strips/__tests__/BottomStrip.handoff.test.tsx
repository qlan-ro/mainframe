/** What the branch menu gets to hand a conflict to the session's agent with. */
import { expect, it } from 'vitest';
import { branchMenu, composer, renderStrip } from './bottom-strip-fixture';

it.each([
  ['', 'Resolve this'],
  ['also check the tests', 'also check the tests\n\nResolve this'],
])('puts the message in the session’s composer below what is typed: %j', (typed, text) => {
  composer.text = typed;
  renderStrip();
  branchMenu.agentComposer!.put('Resolve this');
  expect(composer.setText).toHaveBeenCalledExactlyOnceWith(text);
});

it('offers no composer in a session that can only be read', () => {
  renderStrip({ fixed: true });
  expect(branchMenu.agentComposer).toBeUndefined();
});
