import { useState } from 'react';
import { RecommendationRow } from '../RecommendationRow';
import type { AutomationRecommendation } from '@qlan-ro/mainframe-types';
import type { SkillsCliScope } from '@qlan-ro/mainframe-types';
import { SectionHeader } from '@/components/ui/section-header';
import { SkillListRow } from './SkillListRow';
import type { SkillRow, SkillRows } from './skill-rows';
import type { CatalogStatus, SearchStatus } from './use-skills-browse-store';

import { StateRow } from '@/features/shared/StateRow';

interface SkillsListProps {
  rows: SkillRows & { files: AutomationRecommendation[]; suggested: SkillRow[] };
  projectName?: string;
  mode: 'catalog' | 'search';
  /** False until the manifest's first read lands — a refetch does not clear it. */
  manifestLoaded: boolean;
  catalogStatus: CatalogStatus;
  searchStatus: SearchStatus;
  searchError: string | null;
  /** Key of the row whose install or uninstall is in flight, or null. */
  runningKey: string | null;
  disabled: boolean;
  onReloadInstalled: () => void;
  onReloadRegistry: () => void;
  onInstall: (row: SkillRow, scope: SkillsCliScope) => void;
  onUninstall: (row: SkillRow, scope: SkillsCliScope, anchor: HTMLElement | null) => void;
}

export function SkillsList(props: SkillsListProps) {
  const { rows, mode, manifestLoaded, catalogStatus, searchStatus } = props;
  const { runningKey, disabled, onInstall, onUninstall } = props;

  const registryLoading =
    mode === 'search' ? searchStatus === 'searching' : catalogStatus === 'idle' || catalogStatus === 'loading';

  if (!manifestLoaded)
    return (
      <StateRow
        state="loading"
        message="Loading skills…"
        onRetry={props.onReloadInstalled}
        testId="skills-browse-manifest-retry"
      />
    );

  const renderRow = (row: SkillRow) => (
    <SkillListRow
      key={row.key}
      row={row}
      running={runningKey === row.key}
      disabled={disabled}
      onInstall={onInstall}
      onUninstall={onUninstall}
    />
  );

  const hasSuggestions = !!(rows.files.length || rows.suggested.length);
  const showHeaders = hasSuggestions || (rows.installed.length > 0 && (rows.available.length > 0 || registryLoading));

  return (
    <div className="flex flex-col gap-0.5">
      {hasSuggestions && (
        <>
          <SectionHeader className="break-all">Suggested for {props.projectName ?? 'this project'}</SectionHeader>
          {rows.suggested.map(renderRow)}
          {rows.files.map((rec) => (
            <SkillFile key={rec.id} rec={rec} />
          ))}
        </>
      )}
      {rows.installed.length > 0 ? (
        <>
          {showHeaders ? <SectionHeader className="px-2 pt-0">Installed</SectionHeader> : null}
          {rows.installed.map(renderRow)}
        </>
      ) : null}

      {showHeaders && (rows.available.length > 0 || registryLoading) ? (
        <SectionHeader className="px-2">From skills.sh</SectionHeader>
      ) : null}
      <RegistryHalf {...props} registryLoading={registryLoading} renderRow={renderRow} />
    </div>
  );
}

export function SkillFile({ rec }: { rec: AutomationRecommendation }) {
  const [copied, setCopied] = useState(false);
  return <RecommendationRow rec={rec} copied={copied} onCopied={() => setCopied(true)} />;
}

function RegistryHalf({
  rows,
  mode,
  catalogStatus,
  searchStatus,
  searchError,
  registryLoading,
  onReloadRegistry,
  renderRow,
}: SkillsListProps & { registryLoading: boolean; renderRow: (row: SkillRow) => React.ReactNode }) {
  const retry = { onRetry: onReloadRegistry, testId: 'skills-browse-registry-retry' };
  if (registryLoading) return <StateRow state="loading" message="Loading skills…" {...retry} />;

  if (mode === 'search') {
    if (searchStatus === 'error') {
      return (
        <div data-testid="skills-browse-search-error" className="px-2">
          <StateRow
            state="failed"
            message="Couldn’t search skills.sh"
            reason={searchError ?? 'It didn’t answer'}
            {...retry}
          />
        </div>
      );
    }
    if (rows.available.length === 0 && rows.installed.length === 0) {
      return <Note testId="skills-browse-no-results">No skills match that search</Note>;
    }
  } else {
    if (!rows.available.length && (rows.files.length || rows.suggested.length)) return null;
    if (catalogStatus === 'unavailable') {
      return <Note testId="skills-browse-catalog-unavailable">Search skills.sh to find a skill to install</Note>;
    }
    if (rows.available.length === 0 && rows.installed.length === 0) {
      return <Note testId="skills-browse-catalog-empty">The registry returned no skills</Note>;
    }
  }

  return <>{rows.available.map(renderRow)}</>;
}

function Note({ testId, children }: { testId: string; children: string }) {
  return (
    <p data-testid={testId} className="px-2 py-1.5 text-xs text-muted-foreground">
      {children}
    </p>
  );
}
