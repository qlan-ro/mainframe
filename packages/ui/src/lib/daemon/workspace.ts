import { getActiveDaemon } from './active-daemon';

export const isWorkspace = (id: string) => id.startsWith('workspace:');
export const inProjectWorkspace = () => isWorkspace(getActiveDaemon().id);
