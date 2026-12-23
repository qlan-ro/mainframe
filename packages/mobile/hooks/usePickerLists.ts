import { useEffect, useRef, useState } from 'react';
import type { AgentConfig, CustomCommand, Skill } from '@qlan-ro/mainframe-types';
import { getAgents, getCommands, getSkills } from '../lib/api';

interface PickerLists {
  commands: CustomCommand[];
  skills: Skill[];
  agents: AgentConfig[];
}

const NONE: PickerLists = { commands: [], skills: [], agents: [] };

/**
 * What the `/` and `@` pickers offer, read once per provider and folder. A read that failed is tried again
 * the next time a picker opens; until then its part of the list would stay empty for as long as the chat is open.
 */
export function usePickerLists(adapterId: string | undefined, projectPath: string | undefined, open: boolean) {
  const [lists, setLists] = useState(NONE);
  const read = useRef('');
  useEffect(() => {
    if (!adapterId || !projectPath) return;
    const place = JSON.stringify([adapterId, projectPath]);
    if (read.current === place) return;
    read.current = place;
    const keep = (found: Partial<PickerLists>) => {
      if (read.current === place) setLists((last) => ({ ...last, ...found }));
    };
    const failed = (error: unknown) => {
      console.warn('[picker] could not read a list:', error);
      if (read.current === place) read.current = '';
    };
    getCommands().then((commands) => keep({ commands }), failed);
    getSkills(adapterId, projectPath).then((skills) => keep({ skills }), failed);
    getAgents(adapterId, projectPath).then((agents) => keep({ agents }), failed);
  }, [adapterId, projectPath, open]);
  return lists;
}
