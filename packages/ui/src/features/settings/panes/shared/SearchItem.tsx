import { type ReactNode, useContext } from 'react';
import { SearchRows, useRowMatch } from '../../settings-search';

export function SearchItem({ words, children }: { words: string; children: ReactNode }) {
  const search = useContext(SearchRows);
  const match = useRowMatch(words, null);
  if (!search) return children;
  if (!match) return null;
  return (
    <SearchRows.Provider value={null}>
      <div className="empty:hidden" data-setting-row="">
        {children}
      </div>
    </SearchRows.Provider>
  );
}
