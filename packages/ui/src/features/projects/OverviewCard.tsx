import type { ReactNode } from 'react';
import { OverviewSection } from './page/OverviewSection';

/** A section of a project's Overview for a list that brings its own rows. */
export function OverviewCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <OverviewSection title={title} testId="overview-card" action={action}>
      <div className="-mx-1 grid">{children}</div>
    </OverviewSection>
  );
}
