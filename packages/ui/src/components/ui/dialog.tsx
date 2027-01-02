import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { FocusReturnScope, useFocusReturn, useFocusTrigger, useHeldFocus } from '@/components/ui/dialog-focus';
import { Button } from '@/components/ui/button';
import { useDialogResize } from '@/components/ui/dialog-resize';
import { FadeLabel } from '@/components/ui/fade-label';
import { XIcon } from 'lucide-react';
function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return (
    <FocusReturnScope open={props.open ?? props.defaultOpen}>
      <DialogPrimitive.Root data-slot="dialog" {...props} />
    </FocusReturnScope>
  );
}
function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  useFocusTrigger();
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}
function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}
function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}
function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 has-[~[data-dims][data-state=open]]:bg-transparent has-[~[data-dims][data-state=open]]:backdrop-blur-none!',
        className,
      )}
      {...props}
    />
  );
}
function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeButtonClassName,
  overlayClassName,
  resizeKey,
  onCloseAutoFocus,
  onInteractOutside,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  /** Repositions the built-in close — compact band headers (px-4 py-3) center it with `top-1.5`. */
  closeButtonClassName?: string;
  /** For a window that leaves the page as it is. Otherwise only the top window dims what is behind it. */
  overlayClassName?: string;
  /** Opt-in corner-resize: a stable per-dialog key, persisted in the UI-chrome store. Omit for no behavior change. */
  resizeKey?: string;
}) {
  const { style, dragging, grabber } = useDialogResize(resizeKey);
  const returnFocus = useFocusReturn(onCloseAutoFocus);
  const held = useHeldFocus(ref);
  return (
    <DialogPortal>
      <DialogOverlay data-dims={overlayClassName ? undefined : ''} className={overlayClassName} />
      <DialogPrimitive.Content
        ref={held}
        data-slot="dialog-content"
        style={style}
        className={cn(
          'fixed top-1/2 left-1/2 z-50 grid w-full grid-cols-1 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-6 rounded-tile bg-popover p-6 text-sm text-popover-foreground shadow-mf-pop ring-1 ring-border duration-100 outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          className,
          dragging && 'transition-none',
        )}
        onCloseAutoFocus={returnFocus}
        onInteractOutside={(event) => {
          // A notice lies over the dialog, not beside it.
          if (event.target instanceof Element && event.target.closest('[data-sonner-toast]')) event.preventDefault();
          else onInteractOutside?.(event);
        }}
        {...props}
      >
        {children}
        {grabber}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            {/* Stable testid: the e2e suite and several unit tests address the
                built-in close of whatever dialog is open. */}
            <Button
              variant="ghost"
              className={cn('absolute top-4.5 right-4', closeButtonClassName)}
              size="icon-sm"
              data-testid="dialog-close"
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}
function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={cn('flex flex-col gap-2', className)} {...props} />;
}
function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  );
}
function DialogTitle({
  className,
  children,
  fade = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title> & { fade?: boolean }) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('font-heading text-title font-semibold', fade && 'min-w-0', className)}
      {...props}
    >
      {fade ? <FadeLabel className="block">{children}</FadeLabel> : children}
    </DialogPrimitive.Title>
  );
}
function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        'text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  );
}
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
