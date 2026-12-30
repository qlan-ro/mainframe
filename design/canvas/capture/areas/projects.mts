import { addBots, addNarrowPage, addProjectPage } from './groups/projects-page.mts';
import { addHandOff } from './groups/projects-hand-off.mts';
import { addHome } from './groups/projects-home.mts';
import { addShared } from './groups/projects-shared.mts';
import type { CaptureArea } from '../types.mts';

const area: CaptureArea = { boards: [], groups: [] };
for (const add of [addHome, addProjectPage, addNarrowPage, addBots, addShared, addHandOff]) add(area);

export default area;
