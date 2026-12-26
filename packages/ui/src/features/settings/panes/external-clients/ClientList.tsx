import type { ExternalMcpClient, Project } from '@qlan-ro/mainframe-types';
import { Button, RowActions } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { SectionHeader } from '@/components/ui/section-header';
import { requestConfirm } from '@/lib/confirm-bridge';
import { permissionLabel } from '@/features/chat/composer/config-toolbar/permission-modes';

interface Props {
  clients: ExternalMcpClient[];
  projects: Project[];
  busy: boolean;
  onRevoke: (id: string) => Promise<void>;
}

export function ClientList({ clients, projects, busy, onRevoke }: Props) {
  return (
    <section className="grid min-w-0 gap-3 border-t border-border pt-5">
      <SectionHeader className="p-0">Connected clients</SectionHeader>
      {!clients.length && <p className="text-sm text-muted-foreground">No clients have access yet.</p>}
      <ul className="divide-y divide-border">
        {clients.map((client) => (
          <ClientRow key={client.id} client={client} projects={projects} busy={busy} onRevoke={onRevoke} />
        ))}
      </ul>
    </section>
  );
}

function ClientRow({ client, projects, busy, onRevoke }: Omit<Props, 'clients'> & { client: ExternalMcpClient }) {
  const revoke = (anchor: HTMLElement) =>
    void requestConfirm({
      anchor,
      title: 'Revoke access?',
      name: client.name,
      body: 'Its key stops working at once. To connect it again you add it as a new client.',
      action: () => onRevoke(client.id),
      confirmLabel: 'Revoke access',
      pendingLabel: 'Revoking…',
      destructive: true,
      testid: `external-clients-revoke-${client.id}-confirm`,
    });
  const projectNames = client.projectIds
    .map((id) => projects.find((p) => p.id === id)?.name ?? 'Removed project')
    .join(', ');
  return (
    <li
      className="group flex min-w-0 items-start justify-between gap-3 py-3"
      data-testid={`external-clients-row-${client.id}`}
    >
      <div className="min-w-0 flex-1">
        <FadeLabel className="text-sm font-medium">{client.name}</FadeLabel>
        <p className="text-xs text-muted-foreground">
          {client.access === 'read' ? 'Read only' : `Control up to ${permissionLabel(client.maxPermissionMode)}`}
          {client.answerPrompts && ' · answers prompts'}
        </p>
        <FadeLabel className="text-xs text-muted-foreground">{projectNames}</FadeLabel>
        <p className="text-xs text-muted-foreground">
          {client.lastUsedAt ? `Last used ${new Date(client.lastUsedAt).toLocaleString()}` : 'Not used yet'}
        </p>
      </div>
      <RowActions>
        <Button
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={(event) => revoke(event.currentTarget)}
          data-testid={`external-clients-revoke-${client.id}`}
        >
          Revoke…
        </Button>
      </RowActions>
    </li>
  );
}
