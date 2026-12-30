import type { ReactNode } from 'react';

export type Notice = { icon: ReactNode; title: string; text: string };

interface GuestNoticeProps extends Notice {
  testId: string;
  children?: ReactNode;
}

/** Says why the main column has nothing to show for a teammate's session or one on an offline worker. */
export function GuestNotice({ icon, title, text, testId, children }: GuestNoticeProps) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 overflow-auto p-6 text-center"
    >
      <span aria-hidden="true" className="mb-2 text-muted-foreground [&_svg]:size-5">
        {icon}
      </span>
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-balance text-muted-foreground">{text}</p>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}
