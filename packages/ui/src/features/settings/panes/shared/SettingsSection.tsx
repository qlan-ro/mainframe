import { SectionHeader } from '@/components/ui/section-header';
import { SearchRows } from '../../settings-search';
import { useContext, type ReactNode } from 'react';

interface SettingsSectionProps {
  title: string;
  titleId?: string;
  description?: ReactNode;
  testId?: string;
  /** At the end of the heading's line. */
  action?: ReactNode;
  children: ReactNode;
}

export function SettingsSection({ title, titleId, description, testId, action, children }: SettingsSectionProps) {
  const search = useContext(SearchRows);
  return (
    <SearchRows.Provider value={search && { ...search, group: title }}>
      <section
        className={
          search
            ? 'flex flex-col gap-3 [&:not(:has([data-setting-row]))]:hidden'
            : 'flex flex-col gap-3 border-t border-border py-5 first:border-t-0 first:pt-0'
        }
        data-testid={testId}
      >
        <div>
          <SectionHeader className="p-0" trailing={action}>
            <span id={titleId}>{title}</span>
          </SectionHeader>
          {description && <p className="mt-1 max-w-xl text-xs text-muted-foreground">{description}</p>}
        </div>
        {children}
      </section>
    </SearchRows.Provider>
  );
}
