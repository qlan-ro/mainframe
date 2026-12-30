import { Spinner } from '@/components/ui/spinner';
import { useEffect, useMemo, useState } from 'react';
import type { AutomationRecommendation, SkillsCliScope } from '@qlan-ro/mainframe-types';
import { Input } from '@/components/ui/input';
import { StateRow } from '@/features/shared/StateRow';
import { SectionHeader } from '@/components/ui/section-header';
import { useSkillsNonce } from '@/features/skills/use-skills-revalidation';
import { CliUnavailable } from './CliUnavailable';
import { FailureTail } from './FailureTail';
import { InstallBand } from './InstallBand';
import { confirmUninstall } from './confirm-uninstall';
import { buildSkillRows, type SkillRow } from './skill-rows';
import { SkillFile, SkillsList } from './SkillsList';
import { selectBrowseMode, selectBrowseRows, useSkillsBrowseStore } from './use-skills-browse-store';
import { useSkillsCliStore } from './use-skills-cli-store';

import { recommendedSkills } from './suggested-skills';
interface SkillsSectionProps {
  suggestions?: AutomationRecommendation[];
  projectName?: string;

  projectId: string;
  adapterId?: string;
}

interface SkillSearchProps {
  adapterId?: string;
  fetching: boolean;
  failed: boolean;
  error: string | null;
  onReload: () => Promise<void>;
}

function SkillSearch({ adapterId, fetching, failed, error, onReload }: SkillSearchProps) {
  const query = useSkillsBrowseStore((s) => s.query);
  const setQuery = useSkillsBrowseStore((s) => s.setQuery);
  return (
    <div className="shrink-0 border-b border-border px-4 py-3">
      <div className="relative">
        <Input
          data-testid="skills-browse-search"
          className="pr-8"
          value={query}
          placeholder="Search your skills and skills.sh"
          aria-label="Search skills"
          onChange={(e) => setQuery(e.target.value)}
        />
        {fetching ? (
          <span
            data-testid="skills-browse-loading"
            role="status"
            aria-label="Loading skills"
            className="absolute right-3 top-1/2 -translate-y-1/2"
          >
            <Spinner aria-hidden className="size-3.5 text-muted-foreground" />
          </span>
        ) : null}
      </div>

      {adapterId && adapterId !== 'claude' ? (
        <p data-testid="skills-section-adapter-note" className="pt-1.5 text-xs text-muted-foreground">
          {"The composer and sidebar skill lists show Claude's skills."}
        </p>
      ) : null}

      {/* Without the manifest every row looks new, which is a claim the panel can't make. */}
      {failed ? (
        <div data-testid="skills-browse-manifest-error" className="pt-1.5">
          <StateRow
            state="failed"
            message="Couldn’t mark your installed skills"
            reason={error ?? 'The worker didn’t answer'}
            onRetry={onReload}
            testId="skills-browse-manifest-retry"
          />
        </div>
      ) : null}
    </div>
  );
}

function useActions({ projectId, adapterId }: SkillsSectionProps) {
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const installing = useSkillsCliStore((s) => s.installing);
  const uninstallingKey = useSkillsCliStore((s) => s.uninstallingKey);
  const install = useSkillsCliStore((s) => s.install);
  const uninstall = useSkillsCliStore((s) => s.uninstall);
  async function run(row: SkillRow, work: Promise<boolean>) {
    setRunningKey(row.key);
    try {
      return await work;
    } finally {
      setRunningKey(null);
    }
  }

  function installSkill(row: SkillRow, scope: SkillsCliScope) {
    if (!row.source) return;
    void run(row, install(projectId, row.source, [row.skillId], scope, adapterId));
  }

  async function uninstallSkill(row: SkillRow, scope: SkillsCliScope, anchor: HTMLElement | null) {
    await confirmUninstall(row, scope, anchor, () =>
      run(row, uninstall(projectId, [row.skillId], scope, adapterId, !row.source)),
    );
  }

  return { runningKey, installSkill, uninstallSkill, busy: installing || uninstallingKey !== null };
}
function useRecommendations({ projectId, adapterId, suggestions }: SkillsSectionProps) {
  const nonce = useSkillsNonce();
  const query = useSkillsBrowseStore((s) => s.query);
  const items = useSkillsBrowseStore(selectBrowseRows);
  const loadCatalog = useSkillsBrowseStore((s) => s.loadCatalog);
  const resetBrowse = useSkillsBrowseStore((s) => s.reset);
  const status = useSkillsCliStore((s) => s.status);
  const entries = useSkillsCliStore((s) => s.entries);
  const loadManifest = useSkillsCliStore((s) => s.loadManifest);
  const rows = useMemo(
    () =>
      recommendedSkills(
        buildSkillRows(entries, items, query.trim()),
        query.trim() ? [] : (suggestions ?? []).filter((rec) => status === 'available' || rec.targetPath),
      ),
    [entries, items, query, suggestions, status],
  );

  useEffect(() => {
    void loadManifest(projectId, adapterId);
  }, [loadManifest, projectId, adapterId, nonce]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // The registry lists are global, but a stale query outliving the panel would
  // reopen it mid-search on a term the user has forgotten typing.
  useEffect(() => resetBrowse, [resetBrowse]);

  return rows;
}

function useSkillList(props: SkillsSectionProps) {
  const rows = useRecommendations(props);
  const catalogStatus = useSkillsBrowseStore((s) => s.catalogStatus);
  const searchStatus = useSkillsBrowseStore((s) => s.searchStatus);
  const searchError = useSkillsBrowseStore((s) => s.searchError);
  const mode = useSkillsBrowseStore(selectBrowseMode);
  const manifestLoaded = useSkillsCliStore((s) => s.loaded);
  return { rows, mode, catalogStatus, searchStatus, searchError, manifestLoaded };
}

export function SkillsSection(props: SkillsSectionProps) {
  const { projectId, adapterId, projectName } = props;
  const list = useSkillList(props);
  const { runningKey, installSkill, uninstallSkill, busy } = useActions(props);
  const status = useSkillsCliStore((s) => s.status);
  const unavailable = useSkillsCliStore((s) => s.unavailable);
  const failure = useSkillsCliStore((s) => s.failure);
  const error = useSkillsCliStore((s) => s.error);
  const loadManifest = useSkillsCliStore((s) => s.loadManifest);
  const reloadRegistry = useSkillsBrowseStore((s) => s.reload);
  const reloadInstalled = () => loadManifest(projectId, adapterId);
  const fetching =
    status === 'idle' ||
    status === 'loading' ||
    list.catalogStatus === 'idle' ||
    list.catalogStatus === 'loading' ||
    list.searchStatus === 'searching';
  if (status === 'unavailable' && unavailable) {
    return (
      <section className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3">
        {list.rows.files.map((rec) => (
          <SkillFile rec={rec} key={rec.id} />
        ))}
        <CliUnavailable executable={unavailable.executable} packageRunner={unavailable.packageRunner} />
      </section>
    );
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      {/* Search and the source band frame the list; only the list scrolls. */}
      <SkillSearch
        adapterId={adapterId}
        fetching={fetching}
        failed={status === 'error'}
        error={error}
        onReload={reloadInstalled}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <SkillsList
          {...list}
          key={projectId}
          projectName={projectName}
          runningKey={runningKey}
          disabled={busy}
          onReloadInstalled={() => void reloadInstalled()}
          onReloadRegistry={reloadRegistry}
          onInstall={installSkill}
          onUninstall={uninstallSkill}
        />
      </div>

      <div className="shrink-0 border-t border-border px-4 pb-3 pt-2">
        <SectionHeader className="px-0 pt-0">Install from a source</SectionHeader>
        <InstallBand projectId={projectId} adapterId={adapterId} />
        {failure ? <FailureTail message={failure.message} tail={failure.tail} /> : null}
      </div>
    </section>
  );
}
