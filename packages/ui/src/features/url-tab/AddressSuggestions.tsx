import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { SectionHeader } from '@/components/ui/section-header';
import { useLaunchActions } from '@/features/run/use-launch-actions';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useRecentAddresses } from '@/store/recent-addresses';

const placeOf = (project: string | undefined, scope: string | null | undefined) =>
  JSON.stringify([getActiveDaemon().id, project, scope]);

export function rememberAddress(project: string | undefined, address: string) {
  useRecentAddresses.getState().remember(placeOf(project, useActiveBasesStore.getState().scopeKey), address);
}

const serverAddress = ({ url, port }: LaunchConfiguration) => url ?? (port ? `http://localhost:${port}/` : null);

/** Without the parts that every address has. */
const shown = (address: string) => address.replace(/^https?:\/\//, '').replace(/\/$/, '');

function AddressRow({
  testId,
  name,
  address,
  onOpen,
}: {
  testId: string;
  name?: string;
  address: string;
  onOpen: (url: string) => void;
}) {
  return (
    <Button
      variant="ghost"
      className="w-full justify-start gap-3 px-2 font-normal"
      data-testid={testId}
      onClick={() => onOpen(address)}
    >
      <FadeLabel className="flex-1 text-left">{name ?? shown(address)}</FadeLabel>
      {name && <span className="shrink-0 font-mono text-xs text-muted-foreground">{shown(address)}</span>}
    </Button>
  );
}

/** What a blank tab offers to open: the project's running servers, then the addresses typed here before. */
export function AddressSuggestions({ project, onOpen }: { project?: string; onOpen: (url: string) => void }) {
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const { configs, scopeStatuses } = useLaunchActions(useDaemonPort(), projectId, chatId, draftFolder);
  const servers = configs.flatMap((config) => {
    const address = serverAddress(config);
    return address && scopeStatuses[config.name] === 'running' ? [{ name: config.name, address }] : [];
  });
  const scope = useActiveBasesStore((s) => s.scopeKey);
  const recent = useRecentAddresses((s) => s.places[placeOf(project, scope)]) ?? [];
  if (!servers.length && !recent.length)
    return <p className="m-auto text-xs text-muted-foreground">Type an address above to open a page</p>;
  return (
    <>
      {servers.length > 0 && (
        <section>
          <SectionHeader>Running now</SectionHeader>
          {servers.map((server) => (
            <AddressRow key={server.name} testId={`url-server-${server.name}`} {...server} onOpen={onOpen} />
          ))}
        </section>
      )}
      {recent.length > 0 && (
        <section>
          <SectionHeader>Recent</SectionHeader>
          {recent.map((address, index) => (
            <AddressRow key={address} testId={`url-recent-${index}`} address={address} onOpen={onOpen} />
          ))}
        </section>
      )}
    </>
  );
}
