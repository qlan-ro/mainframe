import type { ComponentProps } from 'react';
import { StateRow } from './StateRow';

/** The one-line state of a whole tab or viewer, in the middle of its space. */
export function CenteredState(props: ComponentProps<typeof StateRow>) {
  return (
    <div className="grid h-full min-h-0 flex-1 grid-cols-[minmax(0,max-content)] content-center justify-center p-4">
      <StateRow {...props} />
    </div>
  );
}
