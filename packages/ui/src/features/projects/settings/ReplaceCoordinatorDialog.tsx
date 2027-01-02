import { FieldMessage } from '@/components/ui/field-feedback';
import { useRef, useState } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import type { CloudCoordinator } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import type { ProjectAccess } from '../../cloud/project-knowledge';
import { refreshCloud } from '../../cloud/workspace';
import { resolveDefaultAdapterId } from '../../sessions/new-thread/default-adapter';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { refreshBots, useOpenBot } from '../bot-directory';
import { useHoldCoordinator } from '../coordinator-sync';
import { workerProject } from '../placement/open-placed';
import {
  coordinatorSlot,
  preferredWorker,
  unpinConversation,
  usePlacement,
  type Origin,
} from '../placement/placement-store';
import { workerApi } from '../placement/worker-client';

interface Props {
  projectName: string;
  coordinator: ProjectBot;
  origin: Origin;
  access: ProjectAccess | null;
  close: () => void;
}

/** Names a shared project's coordinator for every member, once per name however often the worker fails after it. */
function usePublish(access: ProjectAccess | null) {
  const published = useRef<CloudCoordinator>(undefined);
  return async (name: string) => {
    if (!access) return undefined;
    if (published.current?.name !== name) {
      const { account, project } = access;
      const revision = published.current?.revision ?? project.coordinatorRevision;
      published.current = await account.api.replaceCoordinator(project.id, name, revision);
      void refreshCloud();
    }
    return published.current.revision;
  };
}

function useRemoteReplacement(origin: Origin, projectName: string) {
  const prior = useRef<{ workerId: string; projectId: string; previousId: string }>(undefined);
  return async () => {
    const workerId = preferredWorker(usePlacement.getState(), origin);
    if (workerId === origin.workerId) return;
    const projectId = await workerProject(workerId, origin, projectName, true);
    if (!projectId) {
      if (preferredWorker(usePlacement.getState(), origin) === origin.workerId) return;
      throw new Error('Choose a project on the other worker to replace its coordinator.');
    }
    const api = await workerApi(workerId);
    const { bots } = await api.directory(projectId);
    const bot = bots.find((item) => item.coordinator && !item.removedAt);
    if (!bot) throw new Error('This project has no coordinator.');
    if (bot.chatId) {
      const chat = await api.chat(bot.chatId);
      if (chat.isRunning || chat.displayStatus === 'waiting')
        throw new Error('Wait for the coordinator to finish first.');
    }
    if (prior.current?.workerId !== workerId || prior.current.projectId !== projectId)
      prior.current = { workerId, projectId, previousId: bot.id };
    return { changes: api.changes, projectId, previousId: prior.current.previousId };
  };
}

function useReplacement({ coordinator, origin, access, close, projectName }: Props) {
  const port = useDaemonPort();
  const openBot = useOpenBot();
  const adapters = useAdapters().filter((a) => a.installed);
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const [previousId] = useState(coordinator.id);
  const [name, setName] = useState('');
  const [adapterId, setAdapterId] = useState(
    () => coordinator.adapterId ?? resolveDefaultAdapterId(preferred, adapters),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const publish = usePublish(access);
  const remoteReplacement = useRemoteReplacement(origin, projectName);
  useHoldCoordinator(access?.project.id);
  async function replace() {
    const next = name.trim();
    if (!next || busy) return;
    setBusy(true);
    setError('');
    try {
      const remote = await remoteReplacement();
      const cloudRevision = await publish(next);
      const input = { name: next, adapterId, cloudRevision };
      if (remote)
        await remote.changes.replaceCoordinator(remote.projectId, { ...input, previousId: remote.previousId });
      const { changes } = await workerApi(origin.workerId);
      await changes.replaceCoordinator(origin.projectId, { ...input, previousId });
      unpinConversation(coordinatorSlot(origin));
      await refreshBots(port, origin.projectId);
      close();
      await openBot(origin.projectId);
    } catch (e) {
      setError(e instanceof Error ? e.message : `Couldn’t replace ${coordinator.name}.`);
      setBusy(false);
    }
  }
  return { adapters, name, setName, adapterId, setAdapterId, busy, error, replace };
}

function ProviderSelect({ form }: { form: ReturnType<typeof useReplacement> }) {
  return (
    <Label className="flex items-center justify-between gap-3">
      Provider
      <Select value={form.adapterId} onValueChange={form.setAdapterId} disabled={form.busy}>
        <SelectTrigger className="w-56" aria-label="Provider" data-testid="coordinator-provider">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {form.adapters.map((a) => (
            <SelectItem key={a.id} value={a.id} data-testid={`coordinator-provider-${a.id}`}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Label>
  );
}

export function ReplaceCoordinatorDialog(props: Props) {
  const { coordinator, access, close } = props;
  const form = useReplacement(props);
  return (
    <Dialog open onOpenChange={(open) => !open && !form.busy && close()}>
      <DialogContent showCloseButton={false} data-testid="coordinator-replace">
        <DialogHeader className="pr-8">
          <DialogTitle>Replace {coordinator.name}</DialogTitle>
          <DialogDescription>
            {access
              ? 'Everyone in this project gets a new coordinator and a new, empty chat with it.'
              : 'You start a new, empty chat.'}{' '}
            Chats with {coordinator.name} move to the archive, where you can still read them. The project instructions
            stay.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void form.replace();
          }}
        >
          <Label className="grid gap-2">
            Name
            <Input
              autoFocus
              data-testid="coordinator-name"
              disabled={form.busy}
              value={form.name}
              onChange={(event) => form.setName(event.target.value)}
            />
          </Label>
          <ProviderSelect form={form} />
          <FieldMessage error={form.error} />
          <DialogFooter>
            <Button variant="outline" disabled={form.busy} data-testid="coordinator-replace-cancel" onClick={close}>
              Cancel
            </Button>
            <Button
              type="submit"
              busy={form.busy}
              disabledReason={form.name.trim() ? undefined : 'Give the new one a name first'}
              data-testid="coordinator-replace-confirm"
            >
              {form.error ? 'Try again' : `Replace ${coordinator.name}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
