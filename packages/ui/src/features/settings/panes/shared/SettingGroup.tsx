import { useContext, type ReactNode } from 'react';
import { SectionHeader } from '@/components/ui/section-header';
import { SearchRows } from '../../settings-search';

export function SettingGroup({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const search = useContext(SearchRows);
  return (
    <SearchRows.Provider value={search && { ...search, group: title }}>
      <div className="flex flex-col gap-1 [&:not(:has([data-setting-row]))]:hidden">
        <SectionHeader className="p-0">{title}</SectionHeader>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        <div className="divide-y divide-border">{children}</div>
      </div>
    </SearchRows.Provider>
  );
}
