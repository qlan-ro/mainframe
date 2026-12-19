import { useCallback, useEffect, useMemo, useState } from 'react';
import { Share2Icon } from 'lucide-react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import type { CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudTemplatesApi, type CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { CopyTemplateDialog } from './CopyTemplateDialog';
import { formatTemplateError, shareableBots } from './helpers';
import { PublishTemplateDialog } from './PublishTemplateDialog';
import { TemplateList } from './TemplateList';

export interface BotTemplatesProps {
  transport: CloudTransport;
  project: CloudProject;
  directory: BotDirectory;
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
            error: formatTemplateError(err, 'Couldn’t load project templates.'),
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

export function BotTemplates({ transport, project, directory, localId, port }: BotTemplatesProps) {
  const { api, state, reload, upsert } = useProjectTemplates(transport, project);
  const [publishOpen, setPublishOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<CloudBotTemplate | null>(null);
  const [copyTarget, setCopyTarget] = useState<CloudBotTemplate | null>(null);

  const isOwner = project.role === 'owner';
  const bots = useMemo(() => shareableBots(directory), [directory]);

  return (
    <section className="grid gap-3 pt-2" data-testid="bot-templates-section">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium text-sm">Project templates</h3>
          <p className="text-xs text-muted-foreground">
            Reviewed specialist templates members can copy into their own private bots.
          </p>
        </div>
        {isOwner && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setReplaceTarget(null);
              setPublishOpen(true);
            }}
            data-testid="bot-template-publish-open"
          >
            <Share2Icon />
            Share template…
          </Button>
        )}
      </div>
      <TemplateList
        status={state.status}
        templates={state.templates}
        error={state.error}
        isOwner={isOwner}
        onRetry={reload}
        onCopy={setCopyTarget}
        onReplace={(template) => {
          setReplaceTarget(template);
          setPublishOpen(true);
        }}
      />
      {isOwner && (
        <PublishTemplateDialog
          open={publishOpen}
          api={api}
          bots={bots}
          templates={state.templates}
          initialTarget={replaceTarget}
          onClose={() => {
            setPublishOpen(false);
            setReplaceTarget(null);
          }}
          onSaved={(saved) => {
            upsert(saved);
            mfToast.success(`Shared ${saved.name} template (v${saved.revision})`);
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
    </section>
  );
}
