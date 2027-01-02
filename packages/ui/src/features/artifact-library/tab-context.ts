import { create } from 'zustand';
import { createContext, useLayoutEffect, useContext } from 'react';
import { afterPageClose, type ArtifactLocation } from '@/store/artifact-tab';

export const PageOwner = createContext<object | null>(null);
export const ArtifactTabContext = createContext<ArtifactLocation | null>(null);

export const tabComments = new WeakMap<ArtifactLocation, { key: string; body: string }>();

type Label = { title: string; privateDraft: boolean };
export const useArtifactLabels = create<Map<ArtifactLocation, Label>>(() => new Map());

export function useArtifactLabel(title: string, privateDraft = false) {
  const tab = useContext(ArtifactTabContext);
  useLayoutEffect(() => {
    if (!tab) return;
    useArtifactLabels.setState((current) => new Map(current).set(tab, { title, privateDraft }), true);
    return () => {
      const labels = new Map(useArtifactLabels.getState());
      labels.delete(tab);
      useArtifactLabels.setState(labels, true);
    };
  }, [tab, title, privateDraft]);
  return tab;
}

export function useLeavePage() {
  const owner = useContext(PageOwner);
  return (move: () => void) => (owner ? afterPageClose(owner, move) : move());
}
