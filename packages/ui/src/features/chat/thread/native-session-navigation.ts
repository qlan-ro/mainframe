import type { embedOpenSession } from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { z } from 'zod';
import { createContext } from 'react';

export const NativeSessionNavigation = createContext<((chatId: string, kind: EmbedOpenSessionKind) => void) | null>(
  null,
);

type EmbedOpenSessionKind = z.output<typeof embedOpenSession>['kind'];
