import { useId, type ComponentProps, type ReactNode } from 'react';
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker';

type CheckpointProps = Omit<ComponentProps<'div'>, 'children'> & {
  children: ReactNode;
  icon?: ReactNode;
  iconClassName?: string;
  action?: ReactNode;
};

export function Checkpoint({ children, icon, iconClassName, action, ...props }: CheckpointProps) {
  const labelId = useId();
  return (
    <Marker
      {...props}
      data-slot="checkpoint"
      variant="separator"
      role={action ? undefined : 'separator'}
      aria-labelledby={action ? undefined : labelId}
    >
      {icon && <MarkerIcon className={iconClassName}>{icon}</MarkerIcon>}
      <MarkerContent className="inline-flex items-center gap-2">
        <span
          role={action ? 'separator' : undefined}
          aria-labelledby={action ? labelId : undefined}
          className="min-w-0"
        >
          <span id={labelId}>{children}</span>
        </span>
        {action}
      </MarkerContent>
    </Marker>
  );
}
