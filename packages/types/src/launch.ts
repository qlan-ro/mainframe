export type LaunchProcessStatus = 'stopped' | 'starting' | 'running' | 'failed';

export interface LaunchConfiguration {
  name: string;
  runtimeExecutable: string;
  runtimeArgs: string[];
  port: number | null;
  url: string | null;
  preview?: boolean;
  env?: Record<string, string>;
  /** Set for one the project's own files offer, without a `launch.json`. */
  source?: LaunchSource;
}

/** Where a launch that nobody configured was found. */
export interface LaunchSource {
  /** `package.json`, or the compose file's name. */
  file: string;
  /** The script or service as the file calls it. */
  title: string;
  /** The package's folder below the project, where it runs. Absent at the root. */
  folder?: string;
  /** A service, or a script that keeps something running: listed before the others. */
  start: boolean;
}

export interface LaunchConfig {
  version: string;
  configurations: LaunchConfiguration[];
}
