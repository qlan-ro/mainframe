import type { ComponentProps } from 'react';
import { StateRow } from './StateRow';

/** The one-line state of a whole tab or viewer, in the middle of its space. */
export function CenteredState(props: ComponentProps<typeof StateRow>) {
  return (
    <div className="@container grid h-full min-h-0 flex-1 content-center p-4">
      <div className="grid grid-cols-[minmax(0,max-content)] justify-center @max-3xs:*:flex-wrap @max-3xs:*:justify-center @max-3xs:[&_button]:m-0">
        <StateRow {...props} />
      </div>
    </div>
  );
}
