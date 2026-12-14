import { createContext, type ComponentType } from 'react';
import type { ChatThreadVariant } from './TranscriptThread';

export type ThreadComposer = ComponentType<{ variant: ChatThreadVariant; readOnly: boolean }>;

export const ThreadComposerContext = createContext<ThreadComposer | null>(null);
