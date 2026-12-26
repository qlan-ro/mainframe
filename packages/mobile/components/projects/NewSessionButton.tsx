import { useState } from 'react';
import { Alert } from 'react-native';
import { openScreen } from '../../lib/open-screen';
import type { ProjectGroup } from '../../lib/project-groups';
import { switchServer } from '../../lib/switch-server';
import { assertWorker } from '../../lib/worker-projects';
import { newSessionAdapterId } from '../../store/adapters';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { useServersStore } from '../../store/servers';
import { AddBtn } from '../ui/add-btn';
import { Menu } from '../ui/menu';

type Target = ProjectGroup['targets'][number];
async function start({ worker, projectId }: Target) {
  try {
    const { server, origin } = worker;
    assertWorker(server, origin);
    if (useServersStore.getState().activeId !== server.id) await switchServer(server.id);
    assertWorker(server, origin);
    if (useServersStore.getState().activeId !== server.id) return;
    useDraftSessionStore.getState().init(projectId, newSessionAdapterId());
    openScreen('/chat/' + DRAFT_CHAT_ID);
  } catch {
    Alert.alert('Could not open this project', 'Check the worker connection and try again.');
  }
}

/** Starts a session in this project, on the one connected worker or the one picked from a menu. */
export function NewSessionButton({ group }: { group: ProjectGroup }) {
  const [choosing, setChoosing] = useState(false);
  const targets = group.targets.filter(({ worker }) => worker.state === 'connected');
  const [only, ...others] = targets;
  if (!only) return null;
  return (
    <>
      <AddBtn
        testID="project-new-session"
        label="New session"
        onPress={() => (others.length ? setChoosing(true) : void start(only))}
      />
      <Menu
        visible={choosing}
        onClose={() => setChoosing(false)}
        anchorPageY={0}
        rows={targets.map((target) => ({
          label: `New session on ${target.worker.server.label}`,
          onPress: () => void start(target),
        }))}
      />
    </>
  );
}
