import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import type { CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudTemplatesApi, type CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { mfToast } from '@/lib/toast';
import { useProjectSettings } from '../projects/project-settings-store';
import { SettingsSection } from '../settings/panes/shared/SettingsSection';
import { CopyTemplateDialog } from './CopyTemplateDialog';
import { PublishTemplateDialog } from './PublishTemplateDialog';
import { TemplateList } from './TemplateList';
import { formatCloudError } from '../cloud-team/cloud-errors';

export interface BotTemplatesProps {
  transport: CloudTransport;
  project: CloudProject;
  /** This person's private bots, which the owner can share. */
  bots: readonly ProjectBot[];
  /** The bot whose menu asked to share it, until `onShareClosed`. */
  sharing?: ProjectBot;
  onShareClosed: () => void;
  localId: string;
  port: number;
}

interface ListState {
  status: 'loading' | 'ready' | 'error';
  templates: CloudBotTemplate[];
  error: string;
}

function useProjectTemplates(transport: CloudTransport, project: CloudProject) {
  const api = useMemo(() => createCloudTemplatesApi(transport, project.id), [transport, project.id]);
  const [state, setState] = useState<ListState>({ status: 'loading', templates: [], error: '' });
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => {
    setState((prev) => ({ ...prev, status: 'loading', error: '' }));
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void api.list().then(
      (templates) => {
        if (active) setState({ status: 'ready', templates, error: '' });
      },
      (err) => {
        if (active) {
          setState({
            status: 'error',
            templates: [],
            error: formatCloudError(err, 'Couldn’t load project templates.'),
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [api, project.id, project.membershipId, project.role, tick]);

  const upsert = useCallback((saved: CloudBotTemplate) => {
    setState((prev) => {
      const next = [...prev.templates.filter((t) => t.id !== saved.id), saved].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      );
      return { status: 'ready', templates: next, error: '' };
    });
  }, []);

  return { api, state, reload, upsert };
}

export function BotTemplates(props: BotTemplatesProps) {
  const { transport, project, bots, sharing, onShareClosed, localId, port } = props;
  const { api, state, reload, upsert } = useProjectTemplates(transport, project);
  const [replaceTarget, setReplaceTarget] = useState<CloudBotTemplate | null>(null);
  const [copyTarget, setCopyTarget] = useState<CloudBotTemplate | null>(null);
  const isOwner = project.role === 'owner';
  const { templateAsked, templateShown } = useProjectSettings();
  return (
    <SettingsSection
      title="Templates"
      testId="bot-templates-section"
      description="Bots the owner shares as a starting point. Creating one gives you your own private copy."
    >
      <TemplateList {...state} isOwner={isOwner} onRetry={reload} onCopy={setCopyTarget} onReplace={setReplaceTarget} />
      {isOwner && (
        <PublishTemplateDialog
          open={!!sharing || !!replaceTarget || templateAsked}
          api={api}
          bots={sharing ? [sharing] : bots}
          templates={state.templates}
          initialTarget={replaceTarget}
          onClose={() => {
            setReplaceTarget(null);
            templateShown();
            onShareClosed();
          }}
          onSaved={(saved) => {
            upsert(saved);
            mfToast.success(`Shared ${saved.name} as a template`);
          }}
          onConflictReload={reload}
        />
      )}
      <CopyTemplateDialog
        template={copyTarget}
        localId={localId}
        port={port}
        onClose={() => setCopyTarget(null)}
        onCreated={(created) => {
          mfToast.success(`Created private bot ${created?.name ?? copyTarget?.name ?? ''}`.trim());
        }}
      />
    </SettingsSection>
  );
}
