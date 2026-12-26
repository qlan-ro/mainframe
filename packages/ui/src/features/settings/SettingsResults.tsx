import { useSettingsStore } from '@/store/settings';
import { SETTINGS_TABS } from './settings-tabs';
import { SettingsContent } from './SettingsContent';

import { matchingRows, SearchRows } from './settings-search';

export function SettingsResults({ query, port }: { query: string; port: number }) {
  const open = useSettingsStore((s) => s.setActiveTab);
  const matches = SETTINGS_TABS.map((tab) => ({ ...tab, rows: matchingRows(tab.id, tab.label, query) })).filter(
    ({ rows }) => rows?.size !== 0,
  );
  if (!matches.length) return <p role="status">No settings found.</p>;
  return matches.map(({ id, label, rows }) => (
    <section key={id} className="mb-6">
      <h2>
        <button
          type="button"
          className="text-title font-semibold hover:underline"
          data-testid={'settings-result-' + id}
          onClick={() => open(id)}
        >
          {label}
        </button>
      </h2>
      <SearchRows.Provider value={rows}>
        <SettingsContent key={port} activeTab={id} port={port} />
      </SearchRows.Provider>
    </section>
  ));
}
