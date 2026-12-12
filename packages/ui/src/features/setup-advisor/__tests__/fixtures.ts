import type { AutomationRecommendation, SetupAdvisorReport } from '@qlan-ro/mainframe-types';

export function makeRec(overrides: Partial<AutomationRecommendation> & { id: string }): AutomationRecommendation {
  return {
    category: 'mcp',
    title: `Title of ${overrides.id}`,
    signal: 'default signal',
    why: 'default why',
    command: 'default-command',
    adapters: ['*'],
    provenance: 'vendor-official',
    ...overrides,
  };
}

export function makeReport(
  recommendations: AutomationRecommendation[],
  signals: string[] = ['TypeScript', 'React', 'PostgreSQL'],
): SetupAdvisorReport {
  return {
    fingerprint: {
      languages: ['typescript'],
      frameworks: ['react'],
      databases: [],
      externalApis: [],
      testing: [],
      tooling: [],
      gitHost: null,
      hasClaudeConfig: false,
      hasEnvFiles: false,
      hasLockFiles: false,
      dirs: [],
      fileCount: 3,
      signals,
    },
    recommendations,
  };
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
