import type { ReactNode } from 'react';
import type { WebPage } from '@qlan-ro/mainframe-types';

export interface PageViewProps {
  /** Null while there is nothing to load. A change loads the new address in the same page. */
  url: string | null;
  projectId?: string;
  device: 'desktop' | 'mobile';
  /** A page that isn't visible stays loaded. */
  visible: boolean;
  /** Gets the page once it exists, and null when it is gone. Must be stable. */
  onPage: (page: WebPage | null) => void;
  /** Laid over the page as it was at its last `capture()`. */
  children?: ReactNode;
}
