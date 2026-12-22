import { useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import type { FileHrefTarget } from '@/lib/files/file-href';
import { useHost, type HostBridge } from '@/lib/host';
import { NativeMessageActions } from '../messages/native-message-actions';
import { isTouchTranscript } from '../transcript-density';
import { isShownFile } from '../mentioned-files/mentioned-files';
import { FileRefLink } from './FileRefLink';
import { replyPaths } from './reply-paths';

const homes = new WeakMap<HostBridge, Promise<string>>();

function HomeLink({ label, target, fallback }: { label: string; target: FileHrefTarget; fallback: ReactNode }) {
  const local = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon).kind === 'local';
  const host = useHost();
  const [home, setHome] = useState('');
  useEffect(() => {
    if (!local) return;
    let pending = homes.get(host);
    if (!pending) {
      pending = host.app
        .getHomedir()
        .catch(() => '')
        .then((path) => {
          if (!path.startsWith('/')) homes.delete(host);
          return path;
        });
      homes.set(host, pending);
    }
    void pending.then(setHome);
  }, [host, local]);
  if (!local || !home.startsWith('/')) return fallback;
  const path = home.replace(/\/$/, '') + target.path.slice(1);
  return (
    <FileRefLink href={path} fileTarget={{ ...target, path }}>
      {label}
    </FileRefLink>
  );
}

interface ReplyPathsProps {
  text: string;
  inlineCode?: (content: ReactNode) => ReactNode;
}

export function ReplyPaths({ text, inlineCode }: ReplyPathsProps) {
  const touch = useContext(NativeMessageActions) !== null || isTouchTranscript();
  const result: ReactNode[] = [];
  let end = 0;
  for (const { start, label, target } of replyPaths(text, inlineCode !== undefined)) {
    // The phone has no editor: only a file it can show is a link there.
    if (touch && !isShownFile(target.path)) continue;
    if (start > end) result.push(text.slice(end, start));
    result.push(
      target.path.startsWith('~/') ? (
        <HomeLink
          key={start}
          label={label}
          target={target}
          fallback={label === text && inlineCode ? inlineCode(label) : label}
        />
      ) : (
        <FileRefLink key={start} href={label} fileTarget={target}>
          {label}
        </FileRefLink>
      ),
    );
    end = start + label.length;
  }
  if (!end) return inlineCode ? inlineCode(text) : text;
  if (end < text.length) result.push(text.slice(end));
  return inlineCode && result.length > 1 ? inlineCode(result) : result;
}
