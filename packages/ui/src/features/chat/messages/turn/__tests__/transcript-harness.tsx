/** The transcript tests' shared screen queries and render, over `TurnFixture`. Each test file keeps its own mocks. */
import { render, screen } from '@testing-library/react';
import type { ThreadMessage } from '@assistant-ui/react';
import { TurnFixture } from './fixtures';

/** The finished turn's record, by the name its trigger speaks. */
export const header = () =>
  screen.getByRole('button', {
    name: /^((Finished|Running|Stopped|Ended on an error|Still going): )?(Work(ed|ing)|Thinking|Writing)/,
  });
export const isOpen = () => header().getAttribute('aria-expanded') === 'true';
export const row = (id: string) => screen.queryByTestId(`chat-row-${id}`);

type FixtureProps = Partial<Parameters<typeof TurnFixture>[0]>;

let roots = 0;
/** Renders `messages` under a root of its own, so no two tests share disclosure state. */
export function show(messages: ThreadMessage[], props: FixtureProps = {}) {
  const rootId = `root-${++roots}`;
  const view = render(<TurnFixture rootId={rootId} messages={messages} {...props} />);
  return {
    ...view,
    update: (next: ThreadMessage[], more: FixtureProps = {}) =>
      view.rerender(<TurnFixture rootId={rootId} messages={next} {...props} {...more} />),
  };
}
