import { type ReactNode } from 'react';
import { Card, CardTitle } from '@/components/ui/card';
export function OverviewCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="gap-1 rounded-lg p-2 shadow-none">
      <CardTitle className="flex min-h-6 items-center justify-between gap-2 px-1 text-body">
        {title}
        {action}
      </CardTitle>
      {children}
    </Card>
  );
}
