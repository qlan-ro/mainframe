import type { CaptureArea } from '../types.mts';
import { groups as states } from './groups/session-panel-states.mts';
import { groups as activity } from './groups/session-panel-activity.mts';
import { groups as layouts } from './groups/session-panel-layouts.mts';

const area: CaptureArea = {
  boards: [
    {
      file: 'Chat-SessionPanel-States',
      title: 'Session panel — sections',
      subtitle: 'What the session uses and does, one section per kind of thing. Empty sections are left out.',
      width: 1700,
    },
    {
      file: 'Chat-SessionPanel-ActivitySection',
      title: 'Session panel — Activity',
      subtitle: 'Each row is a name, with its state at the end (R6, R13).',
      width: 1400,
    },
    {
      file: 'Chat-SessionPanel-Modes',
      title: 'Session panel — beside the chat, closed, over the chat',
      subtitle: 'A 300 px column at the window’s right edge. Without room for it, it slides over the chat (R11).',
      width: 4400,
    },
    {
      file: 'Chat-SessionPanel-ActivityWindow',
      title: 'Session panel — from a row to the transcript',
      subtitle: 'Monitors, background commands and schedules go to their transcript row (R13).',
      width: 3000,
    },
    {
      file: 'Workspace-SessionPanel',
      title: 'Workspace — session panel beside open files',
      subtitle: 'The right column has a Session side and a Files side (R11, W6).',
      width: 3000,
    },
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
