import { useEffect, useRef } from 'react';
import { useProjectSettings } from '../project-settings-store';
export function useBotNavigation(leave: (next?: () => void) => void) {
  const current = useRef(leave);
  useEffect(() => {
    current.current = leave;
  }, [leave]);
  useEffect(() => {
    useProjectSettings.setState({ guard: (next) => current.current(next) });
    return () => useProjectSettings.setState({ guard: undefined });
  }, []);
}
export function navigate(next: () => void) {
  const guard = useProjectSettings.getState().guard;
  if (guard) guard(next);
  else next();
}
