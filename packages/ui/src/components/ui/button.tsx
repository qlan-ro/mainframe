import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';

import { Check } from 'lucide-react';
import { Spinner } from './spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { cn } from '@/lib/utils';

const framed =
  'border-border bg-background shadow-xs hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:focus-line active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:not-aria-busy:bg-muted! disabled:not-aria-busy:text-muted-foreground! aria-disabled:bg-muted! aria-disabled:text-muted-foreground! aria-disabled:hover:brightness-100 aria-invalid:border-fail aria-invalid:ring-3 aria-invalid:ring-fail/20 dark:aria-invalid:border-fail/50 dark:aria-invalid:ring-fail/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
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
        lg: 'h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        icon: 'size-8',
        // 16px — an affordance nested INSIDE another control (a tab pill's close
        // or stop), where icon-xs's 24px would match the control it sits in.
        'icon-2xs': "size-4 rounded-sm [&_svg:not([class*='size-'])]:size-3",
        'icon-xs':
          "size-6 rounded-[min(var(--radius-md),8px)] in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-md',
        'icon-lg': 'size-8',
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
  };

function SavedLabel({ children }: { children: React.ReactNode }) {
  const [done, setDone] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setDone(true), 1600);
    return () => clearTimeout(timer);
  }, []);
  return done ? (
    children
  ) : (
    <>
      <Check aria-hidden />
      Saved
    </>
  );
}

function buttonLabel({ asChild, children, busy, error, saved }: ButtonProps) {
  if (asChild) return children;
  if (busy)
    return (
      <>
        <Spinner aria-hidden />
        {children}
      </>
    );
  if (error) return 'Try again';
  return saved ? <SavedLabel>{children}</SavedLabel> : children;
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
    disabled,
    ...props
  } = input;
  const Comp = asChild ? Slot.Root : 'button';
  const [open, setOpen] = React.useState(false);
  const blocked = !!disabledReason && !busy;
  const prevent = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (blocked) setOpen(true);
  };
  const button = (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      type={type ?? (asChild ? undefined : 'button')}
      disabled={blocked ? false : busy || disabled}
      aria-busy={busy || undefined}
      aria-live={saved ? 'polite' : undefined}
      {...props}
      {...(blocked || busy ? { 'aria-disabled': blocked || undefined, onClick: prevent, onClickCapture: prevent } : {})}
    >
      {buttonLabel(input)}
    </Comp>
  );
  return (
    <ButtonFeedback
      button={button}
      reason={blocked ? disabledReason : undefined}
      error={busy ? undefined : error}
      open={open}
      onOpenChange={setOpen}
    />
  );
}

function ButtonFeedback({
  button,
  reason,
  error,
  open,
  onOpenChange,
}: {
  button: React.ReactElement;
  reason?: string;
  error?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (reason)
    return (
      <Tooltip open={open} onOpenChange={onOpenChange}>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent sideOffset={6}>{reason}</TooltipContent>
      </Tooltip>
    );
  if (error)
    return (
      <>
        {button}
        <span role="alert" className="min-w-0 text-meta text-fail [overflow-wrap:anywhere]">
          {error}
        </span>
      </>
    );
  return button;
}

function RowActions({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100',
        className,
      )}
      {...props}
    />
  );
}

export { Button, buttonVariants, RowActions };
