/** The two heavy sections of the Automations view, each loaded once. */
const once = <T>(load: () => Promise<T>) => {
  let loading: Promise<T> | undefined;
  return () => (loading ??= load());
};

export const loadEditor = once(() =>
  import('./editor/AutomationEditor').then((m) => ({ default: m.AutomationEditor })),
);
export const loadDetails = once(() =>
  import('./details/AutomationDetails').then((m) => ({ default: m.AutomationDetails })),
);
