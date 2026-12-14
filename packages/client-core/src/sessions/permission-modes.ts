import type { AdapterInfo, ExecutionMode } from '@qlan-ro/mainframe-types';

export type ModeCapabilities = Pick<AdapterInfo['capabilities'], 'autoMode' | 'noUnattended'>;

export function offersMode(mode: ExecutionMode, caps?: ModeCapabilities): boolean {
  if (mode === 'auto') return caps?.autoMode === true;
  if (mode === 'yolo') return !caps?.noUnattended;
  return true;
}

export function startingMode(mode: ExecutionMode = 'default', caps?: ModeCapabilities): ExecutionMode {
  return mode === 'yolo' && !offersMode(mode, caps) ? 'default' : mode;
}
