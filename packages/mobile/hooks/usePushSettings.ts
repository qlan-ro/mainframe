import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { GeneralConfigPatch, NotificationConfig } from '@qlan-ro/mainframe-types';
import { getGeneralSettings, updateGeneralSettings } from '../lib/api';

type Choice = {
  id: string;
  label: string;
  read: (config: NotificationConfig) => boolean;
  patch: (on: boolean) => GeneralConfigPatch['notifications'];
};

/** What the worker pushes, named as in the desktop's notification settings. */
export const PUSH_CHOICES: readonly Choice[] = [
  {
    id: 'tool-request',
    label: 'Tool request',
    read: (c) => c.permission.toolRequest,
    patch: (toolRequest) => ({ permission: { toolRequest } }),
  },
  {
    id: 'user-question',
    label: 'User question',
    read: (c) => c.permission.userQuestion,
    patch: (userQuestion) => ({ permission: { userQuestion } }),
  },
  {
    id: 'plan-approval',
    label: 'Plan approval',
    read: (c) => c.permission.planApproval,
    patch: (planApproval) => ({ permission: { planApproval } }),
  },
  {
    id: 'task-complete',
    label: 'Task complete',
    read: (c) => c.chat.taskComplete,
    patch: (taskComplete) => ({ chat: { taskComplete } }),
  },
  {
    id: 'session-error',
    label: 'Session error',
    read: (c) => c.chat.sessionError,
    patch: (sessionError) => ({ chat: { sessionError } }),
  },
  {
    id: 'attention-request',
    label: 'When Claude asks for your attention',
    read: (c) => c.chat.attentionRequest,
    patch: (attentionRequest) => ({ chat: { attentionRequest } }),
  },
];

type Values = Record<string, boolean>;

const valuesOf = (config: NotificationConfig): Values =>
  Object.fromEntries(PUSH_CHOICES.map(({ id, read }) => [id, read(config)]));

/** The active worker's push choices. Mount it anew for another worker. */
export function usePushSettings(connected: boolean) {
  const [values, setValues] = useState<Values>();
  const [saving, setSaving] = useState<Values>({});
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState<string>();
  // A read that a save overlaps may carry the value from before it, so only the latest read counts.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const read = ++latest.current;
    setLoadFailed(false);
    try {
      const { notifications } = await getGeneralSettings();
      if (read === latest.current) setValues(valuesOf(notifications));
    } catch (error) {
      console.warn('[settings] push settings failed to load', error);
      if (read === latest.current) setLoadFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (connected) void load();
    }, [connected, load]),
  );

  async function save({ id, label, patch }: Choice, on: boolean) {
    setSaveFailed(undefined);
    setSaving((all) => ({ ...all, [id]: on }));
    let saved = true;
    try {
      await updateGeneralSettings({ notifications: patch(on) });
    } catch (error) {
      console.warn('[settings] push setting failed to save', error);
      saved = false;
    }
    latest.current++;
    setSaving(({ [id]: _done, ...others }) => others);
    if (saved) return setValues((all) => ({ ...all, [id]: on }));
    setSaveFailed(label);
    // The worker may have saved it and only the answer got lost.
    void load();
  }

  return { values: values && { ...values, ...saving }, saving, loadFailed, saveFailed, load, save };
}
