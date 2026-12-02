import { useId, useState } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { daemonQualifiedId } from '@/lib/daemon/daemon-qualified-id';
import { useDaemonRegistry } from '../daemon/use-daemon-registry';
import { useEnvironmentSnapshot, type EnvironmentSnapshot } from './use-environment-snapshot';

export function OtherEnvironments() {
  const { activeId, daemons } = useDaemonRegistry();
  return daemons.length > 1 ? (
    <EnvironmentDisclosure key={activeId} daemons={daemons.filter(({ id }) => id !== activeId)} />
  ) : null;
}

function EnvironmentDisclosure({ daemons }: { daemons: DaemonMeta[] }) {
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const panelId = useId();
  return (
    <div className="px-2 pt-1 text-meta">
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!open) setRefresh((value) => value + 1);
          setOpen(!open);
        }}
      >
        <ChevronRight className={open ? 'rotate-90' : undefined} />
        Other environments
      </Button>
      <div id={panelId} hidden={!open}>
        <div className="flex items-center justify-between gap-2 pl-2">
          <span className="text-muted-foreground">Read-only snapshot</span>
          <Button variant="ghost" size="sm" onClick={() => setRefresh((value) => value + 1)}>
            Refresh
          </Button>
        </div>
        <div className="max-h-52 space-y-3 overflow-auto px-2 py-1">
          {daemons.map((daemon) => (
            <EnvironmentGroup
              key={JSON.stringify([daemon.id, daemon.host, daemon.scheme])}
              daemon={daemon}
              open={open}
              refresh={refresh}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function EnvironmentGroup({ daemon, open, refresh }: { daemon: DaemonMeta; open: boolean; refresh: number }) {
  const { id, host, label } = daemon;
  const { status, data } = useEnvironmentSnapshot(id, host, open, refresh);
  const heading = useId();
  const projects = groupSessions(data);
  const statusText = {
    loading: 'Loading…',
    loaded: data?.sessions.length ? '' : 'No sessions',
    unavailable: data ? 'Unavailable · showing previous snapshot' : 'Unavailable',
    'needs-repair': data ? 'Needs repair · showing previous snapshot' : 'Needs repair',
  }[status];
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading} className="break-words font-medium">
        {label}
      </h3>
      <p role="status" className={status === 'needs-repair' ? 'text-warning' : 'text-muted-foreground'}>
        {statusText}
      </p>
      <ul className="space-y-1">
        {projects.map((project) => (
          <li key={daemonQualifiedId(id, project.id)} className="pl-2">
            <div className="break-words text-muted-foreground">{project.name}</div>
            <ul>
              {project.sessions.map(({ id: chatId, title }) => (
                <li key={daemonQualifiedId(id, chatId)} className="break-words py-0.5 pl-2">
                  {title}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function groupSessions(data?: EnvironmentSnapshot) {
  type Session = EnvironmentSnapshot['sessions'][number];
  const groups = new Map(data?.projects.map((project) => [project.id, { ...project, sessions: [] as Session[] }]));
  const unassigned: Session[] = [];
  for (const session of data?.sessions ?? []) {
    (groups.get(session.projectId)?.sessions ?? unassigned).push(session);
  }
  return unassigned.length
    ? [...groups.values(), { id: null, name: 'No matching project', sessions: unassigned }]
    : [...groups.values()];
}
