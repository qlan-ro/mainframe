import { useState } from 'react';
import { RecommendationRow } from '../RecommendationRow';
import type { AutomationRecommendation } from '@qlan-ro/mainframe-types';
import type { SkillsCliScope } from '@qlan-ro/mainframe-types';
import { SectionHeader } from '@/components/ui/section-header';
import { SkillListRow } from './SkillListRow';
import type { SkillRow, SkillRows } from './skill-rows';
import type { CatalogStatus, SearchStatus } from './use-skills-browse-store';

const SKELETON_ROWS = 5;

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
  onInstall: (row: SkillRow, scope: SkillsCliScope) => void;
  onUninstall: (row: SkillRow, scope: SkillsCliScope) => void;
}

export function SkillsList(props: SkillsListProps) {
  const { rows, mode, manifestLoaded, catalogStatus, searchStatus } = props;
  const { runningKey, disabled, onInstall, onUninstall } = props;

  const registryLoading =
    mode === 'search' ? searchStatus === 'searching' : catalogStatus === 'idle' || catalogStatus === 'loading';

  if (!manifestLoaded) return <Skeletons />;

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
  renderRow,
}: SkillsListProps & { registryLoading: boolean; renderRow: (row: SkillRow) => React.ReactNode }) {
  if (registryLoading) return <Skeletons />;

  if (mode === 'search') {
    if (searchStatus === 'error') {
      return (
        <p data-testid="skills-browse-search-error" className="px-2 py-1.5 text-xs text-fail">
          {searchError ?? 'Could not search the skills registry'}
        </p>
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

function Skeletons() {
  return (
    <div className="flex flex-col gap-0.5">
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <div key={i} data-testid="skills-browse-skeleton" className="h-9 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  );
}

function Note({ testId, children }: { testId: string; children: string }) {
  return (
    <p data-testid={testId} className="px-2 py-1.5 text-xs text-muted-foreground">
      {children}
    </p>
  );
}
