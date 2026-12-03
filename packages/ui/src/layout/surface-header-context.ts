import { createContext } from 'react';
import type { SurfaceId } from '@/store/layout';

export const SurfaceHeaderContext = createContext<{
  visible: SurfaceId | null;
} | null>(null);
