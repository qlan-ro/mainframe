import { create } from 'zustand';

export function botDrafts<Base, Draft>() {
  type Edit = { base: Base; draft: Draft; worker: string };
  const useEdits = create<Record<string, Edit | undefined>>(() => ({}));
  return function useDraft(key: string, worker: string) {
    const edit = useEdits((state) => state[key]);
    const clear = () => {
      if (useEdits.getState()[key] === edit) useEdits.setState({ [key]: undefined });
    };
    const remember = (base: Base, draft: Draft, destination = worker) =>
      useEdits.setState({ [key]: { base, draft, worker: destination } });
    return { edit, clear, remember };
  };
}
