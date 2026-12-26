import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore, type SettingsTab } from '@/store/settings';
import { needsWorkerValues, SETTINGS_TABS } from './settings-tabs';
import { SettingsContent } from './SettingsContent';
import { matches, matchesList, SearchRows } from './settings-search';
import { HistoryCleanup } from './panes/general/HistoryCleanup';
import { HistoryReleaseSettings } from './panes/general/HistoryReleaseSettings';
import { IdleCompactionSettings } from './panes/general/IdleCompactionSettings';
import { WorktreeDirectorySettings } from './panes/general/WorktreeDirectorySettings';
import { SessionDefaults } from './panes/providers/SessionDefaults';
import { ReadingSettings } from './panes/voice/ReadingSettings';
import { VoiceKeys } from './panes/voice/VoiceKeys';
import { SettingsSection } from './panes/shared/SettingsSection';

type SearchProps = { query: string; port: number };

function HistoryResults({ query, port }: SearchProps) {
  const page = 'Worktrees and history';
  return (
    <>
      {matches(query, page, 'worktree directory folder relative path project roots') && (
        <div data-setting-row="">
          <WorktreeDirectorySettings port={port} />
        </div>
      )}
      <IdleCompactionSettings port={port} />
      <HistoryReleaseSettings port={port} />
      {matches(query, page, 'cleanup clean up delete archived sessions retention daily forever') && (
        <div data-setting-row="">
          <HistoryCleanup port={port} />
        </div>
      )}
    </>
  );
}

function ProviderDefaults({ port }: { port: number }) {
  const adapters = useAdapters();
  return <SessionDefaults adapters={adapters} port={port} />;
}

function controls(id: SettingsTab, label: string, props: SearchProps) {
  const { query, port } = props;
  if (matchesList(id, label, query))
    return (
      <div data-setting-row="">
        <SettingsContent port={port} activeTab={id} />
      </div>
    );
  switch (id) {
    case 'providers':
      return <ProviderDefaults port={port} />;
    case 'history':
      return <HistoryResults {...props} />;
    case 'voice':
      return (
        <>
          {matches(query, label, 'OpenAI key') && (
            <div data-setting-row="">
              <SettingsSection title="OpenAI key">
                <VoiceKeys />
              </SettingsSection>
            </div>
          )}
          <SettingsSection title="Reading aloud">
            <ReadingSettings />
          </SettingsSection>
        </>
      );
    case 'general':
    case 'chat':
    case 'notifications':
      return <SettingsContent port={port} activeTab={id} />;
    default:
      return null;
  }
}

/** `waiting` stands in for the results a worker has not sent the values of. */
export function SettingsResults({ waiting, ...props }: SearchProps & { waiting: ReactNode }) {
  const open = useSettingsStore((s) => s.setActiveTab);
  const { query } = props;
  return (
    <div className="group/results">
      <h2 className="mb-5 text-title font-semibold wrap-anywhere">Results for “{query}”</h2>
      {SETTINGS_TABS.map(({ id, label }) => {
        if (waiting && needsWorkerValues(id)) return null;
        const content = controls(id, label, props);
        if (!content) return null;
        return (
          <section key={id} className="mb-6 [&:not(:has([data-setting-row]))]:hidden">
            <h3 className="mb-2">
              <button
                type="button"
                className="flex items-center gap-1 text-title font-semibold hover:underline focus-visible:focus-line"
                data-testid={'settings-result-' + id}
                onClick={() => open(id)}
              >
                {label}
                <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />
              </button>
            </h3>
            <SearchRows.Provider value={matchesList(id, label, query) ? null : { query, page: label }}>
              {content}
            </SearchRows.Provider>
          </section>
        );
      })}
      {waiting || (
        <p role="status" className="group-has-[[data-setting-row]]/results:hidden">
          No settings found.
        </p>
      )}
    </div>
  );
}
