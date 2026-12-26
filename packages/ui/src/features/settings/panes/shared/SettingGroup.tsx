import { useContext, type ReactNode } from 'react';
import { SearchRows } from '../../settings-search';

export function SettingGroup({ title, children }: { title: string; children: ReactNode }) {
  const search = useContext(SearchRows);
  return (
    <SearchRows.Provider value={search && { ...search, group: title }}>
      <div className="flex flex-col gap-1 [&:not(:has([data-setting-row]))]:hidden">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <div className="divide-y divide-border">{children}</div>
      </div>
    </SearchRows.Provider>
  );
}
