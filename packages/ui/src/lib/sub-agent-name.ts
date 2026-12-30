export const subAgentName = (provider: string | undefined): string =>
  provider ? `${provider} sub-agent` : 'Sub-agent';
