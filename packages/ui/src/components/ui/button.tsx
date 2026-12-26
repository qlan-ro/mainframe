import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';

import { Check } from 'lucide-react';
import { Spinner } from './spinner';
import { useButtonReason } from './button-reason';
import { FieldMessage } from './field-feedback';
import { cn } from '@/lib/utils';

const framed =
  'border-border bg-background shadow-xs hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:focus-line active:not-aria-[haspopup]:not-aria-disabled:translate-y-px disabled:pointer-events-none disabled:not-aria-busy:bg-muted! disabled:not-aria-busy:text-muted-foreground! aria-disabled:not-aria-busy:bg-muted! aria-disabled:not-aria-busy:text-muted-foreground! aria-disabled:hover:brightness-100 aria-invalid:border-fail aria-invalid:ring-3 aria-invalid:ring-fail/20 dark:aria-invalid:border-fail/50 dark:aria-invalid:ring-fail/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-accent-fill text-primary-foreground hover:brightness-95',
        outline: framed,
        secondary: framed,
        ghost:
          'hover:bg-sidebar-accent hover:text-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-foreground',
        destructive:
          'bg-destructive/10 text-destructive hover:bg-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30',
        link: 'text-accent-ink underline-offset-4 hover:underline',
      },
      size: {
        default:
          'h-8 gap-1.5 px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-xs in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5',
        icon: 'size-8',
        'icon-xs':
          "size-6 rounded-[min(var(--radius-md),8px)] in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-md',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    busy?: boolean;
    saved?: boolean;
    error?: string;
    disabledReason?: string;
    disabledReasonSide?: 'top' | 'bottom';
  };

/** True for a moment after a save, so the button can say so before it reads as before. */
function useSavedMoment(saved: boolean) {
  const [past, setPast] = React.useState(false);
  if (!saved && past) setPast(false);
  React.useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setPast(true), 1600);
    return () => clearTimeout(timer);
  }, [saved]);
  return saved && !past;
}

function buttonLabel({ asChild, children, busy, error }: ButtonProps, savedNow: boolean) {
  if (asChild) return children;
  if (busy)
    return (
      <>
        <Spinner aria-hidden />
        {children}
      </>
    );
  if (error) return 'Try again';
  if (!savedNow) return children;
  return (
    <>
      <Check aria-hidden className="text-success" />
      Saved
    </>
  );
}

const MENU_KEYS = ['Enter', ' ', 'ArrowDown'];

/** Swallows presses without `disabled`, which would drop the keyboard focus. A menu trigger opens on press, not click. */
function inertProps(onKeyDown: ButtonProps['onKeyDown'], show?: () => void) {
  const prevent = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    show?.();
  };
  return {
    'aria-disabled': true,
    onClick: prevent,
    onClickCapture: prevent,
    onPointerDown: undefined,
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!MENU_KEYS.includes(event.key)) onKeyDown?.(event);
    },
  };
}

function Button(input: ButtonProps) {
  const {
    className,
    variant = 'default',
    size = 'default',
    asChild = false,
    type,
    busy,
    saved,
    error,
    disabledReason,
    disabledReasonSide,
    disabled,
    ref,
    ...props
  } = input;
  const Comp = asChild ? Slot.Root : 'button';
  const reason = busy ? undefined : disabledReason;
  const hinted = (props as { 'data-slot'?: string })['data-slot'] === 'tooltip-trigger';
  const description = props['aria-describedby'];
  const { attach, explanation, describedBy, show } = useButtonReason({
    side: disabledReasonSide,
    reason,
    hinted,
    description,
    ref,
  });
  const savedNow = useSavedMoment(!!saved && !busy && !error && !asChild);
  const look = savedNow && variant === 'default' ? 'outline' : variant;
  return (
    <>
      <Comp
        data-slot="button"
        data-variant={look}
        data-size={size}
        className={cn(buttonVariants({ variant: look, size, className }))}
        type={type ?? (asChild ? undefined : 'button')}
        disabled={reason || busy ? false : disabled}
        aria-busy={busy || undefined}
        aria-live={saved ? 'polite' : undefined}
        {...props}
        ref={attach}
        aria-describedby={describedBy}
        {...((reason || busy) && inertProps(props.onKeyDown, reason ? show : undefined))}
      >
        {buttonLabel(input, savedNow)}
      </Comp>
      {explanation}
      {!busy && <FieldMessage error={error} />}
    </>
  );
}

function RowActions({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 has-[[data-state=open],[aria-busy=true],[role=alert]]:pointer-events-auto has-[[data-state=open],[aria-busy=true],[role=alert]]:opacity-100',
        className,
      )}
      {...props}
    />
  );
}

export { Button, buttonVariants, RowActions };
