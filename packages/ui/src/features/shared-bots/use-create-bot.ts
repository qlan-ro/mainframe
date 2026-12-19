import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createCloudTemplatesApi, type CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { Scope } from './audience';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { createRequestId } from './request-id';

type Options = { status: 'loading' | 'ready' | 'error'; templates: CloudBotTemplate[]; workers: CloudWorker[] };
export type Choice = { templateId: string; workerId: string; name: string };

function useOptions({ account, project }: Scope) {
  const [options, setOptions] = useState<Options>({ status: 'loading', templates: [], workers: [] });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const templates = createCloudTemplatesApi(account.transport, project.id).list();
    const workers = createCloudWorkersApi(account.transport, project.id).list();
    Promise.all([templates, workers]).then(
      ([t, w]) =>
        live && setOptions({ status: 'ready', templates: t, workers: w.filter((x) => !x.retiredAt && x.workspaceId) }),
      () => live && setOptions({ status: 'error', templates: [], workers: [] }),
    );
    return () => {
      live = false;
    };
  }, [account, project.id, project.membershipId, tick]);
  return { options, reload: useCallback(() => setTick((n) => n + 1), []) };
}

export function useCreateBot(scope: Scope, onCreated: (bot: SharedBot) => void) {
  const { options, reload } = useOptions(scope);
  const [choice, setChoice] = useState<Choice>({ templateId: '', workerId: '', name: '' });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const template = options.templates.find((t) => t.id === choice.templateId);
  const worker = options.workers.find((w) => w.id === choice.workerId);
  const reviewed = `${choice.templateId}\n${template?.revision}\n${choice.workerId}\n${choice.name.trim()}`;
  const request = useRef({ reviewed: '', id: '' });
  const api = useMemo(() => createCloudBotsApi(scope.account.transport, scope.project.id), [scope]);

  function choose(next: Partial<Choice>) {
    const picked = next.templateId && options.templates.find((t) => t.id === next.templateId);
    setChoice((prev) => ({ ...prev, ...next, ...(picked ? { name: picked.name } : {}) }));
    setConfirmed(false);
    setError('');
  }

  async function create() {
    if (!template || !worker || !confirmed || busy) return;
    if (request.current.reviewed !== reviewed) request.current = { reviewed, id: createRequestId() };
    setBusy(true);
    setError('');
    try {
      const input = { workerId: worker.id, templateId: template.id, templateRevision: template.revision };
      onCreated(await api.create({ ...input, name: choice.name, requestId: request.current.id, confirmed: true }));
    } catch (failure) {
      const stale = failure instanceof CloudError && failure.status === 409;
      if (stale) {
        setConfirmed(false);
        reload();
      }
      setError(errorText(failure, 'Couldn’t create the shared bot. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const ready = Boolean(template && worker && confirmed && choice.name.trim());
  return { options, choice, choose, template, worker, confirmed, setConfirmed, busy, error, ready, create };
}
