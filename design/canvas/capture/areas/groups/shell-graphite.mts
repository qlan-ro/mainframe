import { stubUsage } from '../../seed.mts';
import type { CaptureBoard, CaptureGroup } from '../../types.mts';

export const graphiteBoard: CaptureBoard = {
  file: 'Shell-Graphite',
  title: 'Shell — Graphite sidebar',
  width: 3100,
  subtitle: 'The 82% sidebar tint over sample backings. Browser capture shows the CSS treatment. macOS supplies the native material.',
};

export function graphiteGroup(seed: CaptureGroup['seed']): CaptureGroup {
  return {
    board: graphiteBoard.file,
    launch: { recordingKey: 'tool-group' },
    before: stubUsage,
    seed,
    states: [
      { id: 'graphite-light', theme: 'light', graphiteBacking: '#20232b', caption: '**Light mode over a dark backing.**' },
      { id: 'graphite-dark', theme: 'dark', graphiteBacking: '#bfc5cd', caption: '**Dark mode over a light backing.**' },
    ],
  };
}
