/** What the open chat's transcript knows of HTML files: whether they show in it, and the one being written now. */
import { createContext, useContext, type ReactNode } from 'react';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useTranscriptScope } from '../../messages/turn/transcript-scope';
import { useHtmlPreviewStatus } from './use-html-preview-status';

const Enabled = createContext(false);
const Live = createContext<HtmlPreviewStatus['live']>(null);

export const useHtmlPreviewsEnabled = () => useContext(Enabled);
export const useLiveHtml = () => useContext(Live);

export function HtmlPreviewsProvider({ children }: { children: ReactNode }) {
  const { chatId } = useTranscriptScope();
  const painted = useAfterFirstPaint();
  const status = useHtmlPreviewStatus(painted ? chatId : undefined);
  return (
    <Enabled.Provider value={status?.enabled ?? false}>
      <Live.Provider value={status?.live ?? null}>{children}</Live.Provider>
    </Enabled.Provider>
  );
}
