import { useWorkerChoices } from '@/features/projects/placement/WorkerSelect';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { RemoteAccessPane } from './panes/remote-access/RemoteAccessPane';
import { useSettingsStore, type SettingsTab } from '@/store/settings';
import { needsWorkerValues, SETTINGS_TABS } from './settings-tabs';
import { SettingsContent } from './SettingsContent';
import { matches, topics, SearchRows } from './settings-search';
import { SPACE_KEYWORDS, WorktreeSpaceRow } from '@/features/disk/WorktreeSpaceRow';
import { HistoryCleanup } from './panes/general/HistoryCleanup';
import { CLAUDE_CHATS_KEYWORDS, ClaudeChatsSettings } from './panes/general/ClaudeChatsSettings';
import { HistoryReleaseSettings } from './panes/general/HistoryReleaseSettings';
import { IdleCompactionSettings } from './panes/general/IdleCompactionSettings';
import { WorktreeDirectorySettings } from './panes/general/WorktreeDirectorySettings';
import { ExternalClientsPane } from './panes/external-clients/ExternalClientsPane';
import { ReadingSettings } from './panes/voice/ReadingSettings';
import { VoiceKeys } from './panes/voice/VoiceKeys';
import { SettingsSection } from './panes/shared/SettingsSection';

type SearchProps = { query: string; port: number };

function HistoryResults({ query, port }: SearchProps) {
  const page = 'Worktrees and history';
  return (
    <>
      {matches(query, page, 'worktree directory folder relative path project folders') && (
        <div data-setting-row="">
          <WorktreeDirectorySettings port={port} />
        </div>
      )}
      {matches(query, page, SPACE_KEYWORDS) && <WorktreeSpaceRow port={port} />}
      {matches(query, page, CLAUDE_CHATS_KEYWORDS) && <ClaudeChatsSettings port={port} />}
      <IdleCompactionSettings port={port} />
      <HistoryReleaseSettings port={port} />
      <HistoryCleanup port={port} />
    </>
  );
}

function Connections({ query, port }: SearchProps) {
  return (
    <>
      {matches(query, 'Connections', topics['remote-access']) && <RemoteAccessPane port={port} />}
      {matches(
        query,
        'Connections',
        'External clients client name projects access answer prompts maximum permission level create key revoke',
      ) && (
        <SearchRows.Provider value={null}>
          <div data-setting-row="">
            <ExternalClientsPane port={port} />
          </div>
        </SearchRows.Provider>
      )}
    </>
  );
}

function VoiceResults({ query }: { query: string }) {
  const workers = useWorkerChoices();
  return (
    <>
      {workers.some((worker) => matches(query, 'Voice OpenAI key', worker.label)) && (
        <SettingsSection title="OpenAI key">
          <VoiceKeys />
        </SettingsSection>
      )}
      <SettingsSection title="Reading aloud">
        <ReadingSettings />
      </SettingsSection>
    </>
  );
}

function controls(id: SettingsTab, label: string, props: SearchProps) {
  const { query, port } = props;
  const content = <SettingsContent port={port} activeTab={id} />;
  switch (id) {
    case 'remote-access':
      return <Connections {...props} />;
    case 'account':
    case 'computer-use':
    case 'credentials':
      if (!matches(query, label, topics[id])) return null;
      return id === 'credentials' ? <div data-setting-row="">{content}</div> : content;
    case 'providers':
    case 'keybindings':
      return content;
    case 'history':
      return <HistoryResults {...props} />;
    case 'voice':
      return <VoiceResults query={query} />;
    case 'general':
    case 'chat':
    case 'notifications':
      return content;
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
          <section
            key={id}
            className="mb-6 [&:not(:has([data-setting-row]))]:hidden [section:has([data-setting-row])~&]:pt-6"
          >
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
            <SearchRows.Provider value={{ query, page: label }}>{content}</SearchRows.Provider>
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
