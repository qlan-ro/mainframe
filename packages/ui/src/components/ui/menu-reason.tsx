import { useId, type ReactNode } from 'react';

export function useMenuReason(children: ReactNode, reason?: string) {
  const id = useId();
  if (!reason) return { children };
  return {
    disabled: false,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
    },
    'aria-disabled': true,
    'aria-describedby': id,
    onClick: (event: React.MouseEvent) => event.preventDefault(),
    onSelect: (event: Event) => event.preventDefault(),
    children: (
      <>
        {children}
        <span
          id={id}
          aria-hidden="true"
          className="basis-full text-xs font-normal wrap-anywhere [svg:first-child~&]:pl-6.5"
        >
          {reason}
        </span>
      </>
    ),
  };
}
