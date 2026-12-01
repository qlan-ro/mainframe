import type { CaptureArea } from '../types.mts';
import { groups as states } from './groups/session-panel-states.mts';
import { groups as activity } from './groups/session-panel-activity.mts';
import { groups as layouts } from './groups/session-panel-layouts.mts';

const area: CaptureArea = {
  boards: [
    {
      file: 'Chat-SessionPanel-States',
      title: 'Session panel — sections',
      subtitle: 'The card fits its content, capped at the chat area. Rows R1–R10 and R12.',
      width: 1700,
    },
    {
      file: 'Chat-SessionPanel-ActivitySection',
      title: 'Session panel — Activity',
      subtitle: 'The kind icon leads, the status sits at the end (R6, R13).',
      width: 1400,
    },
    {
      file: 'Chat-SessionPanel-Modes',
      title: 'Session panel — docked, floating, hidden',
      subtitle: 'Docks from a 1044 px chat column, otherwise floats above the composer (R11).',
      width: 4400,
    },
    {
      file: 'Chat-SessionPanel-ActivityWindow',
      title: 'Session panel — from a row to the transcript',
      subtitle: 'Monitors, background commands and schedules go to their transcript row (R13).',
      width: 3000,
    },
    { file: 'Workspace-SessionPanel', title: 'Workspace — floating session panel', subtitle: 'R11, W6.', width: 3000 },
    {
      file: 'Chat-SessionPanel-ActivityError',
      title: 'Session panel — Activity could not load',
      subtitle: 'The error label is muted rose (`fail`, S6).',
      width: 1000,
    },
  ],
  groups: [...states, ...activity, ...layouts],
};

export default area;
