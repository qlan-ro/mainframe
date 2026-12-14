import { AcpFacadeClient as CoreClient, type AcpFacadeClientDeps } from '@qlan-ro/mainframe-client-core';
import { defaultUrl, defaultSocketFactory } from './acp-client-defaults';
import { browserAcpRuntime } from './acp-browser-runtime';

export type { GapListener, ReplayCursor } from '@qlan-ro/mainframe-client-core';

export class AcpFacadeClient extends CoreClient {
  constructor(profile: string, deps: Partial<AcpFacadeClientDeps> = {}) {
    super(
      {
        url: deps.url ?? (() => defaultUrl(profile)),
        createSocket: deps.createSocket ?? defaultSocketFactory,
        clientInfo: deps.clientInfo ?? { name: 'mainframe-ui', version: '0.0.0' },
        forms: deps.forms ?? true,
      },
      browserAcpRuntime(),
    );
  }
}
