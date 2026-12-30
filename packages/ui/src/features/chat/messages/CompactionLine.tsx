import type { ComponentProps } from 'react';
import { Minimize2Icon } from 'lucide-react';
import { Checkpoint } from './Checkpoint';

/** Where the context was compacted, by the agent or while the chat was idle. */
export function CompactionLine(props: Omit<ComponentProps<typeof Checkpoint>, 'icon' | 'iconClassName' | 'className'>) {
  return (
    <Checkpoint
      {...props}
      className="mf-tr-divider select-none"
      iconClassName="size-3"
      icon={<Minimize2Icon className="size-3" strokeWidth={1.5} />}
    />
  );
}
