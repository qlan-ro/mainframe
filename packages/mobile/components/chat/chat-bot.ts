import { createContext } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import type { ComposerSheetView } from './composer/ComposerSheets';

/** The bot whose chat is on screen: its message box is one line, and what left it stands behind the name above. */
export const ChatBot = createContext<Pick<ProjectBot, 'name' | 'face'> | null>(null);

/** The sheet the menu behind a bot's name asks its message box to open. */
export const useBotSheet = create<{ view: ComposerSheetView | null }>(() => ({ view: null }));
