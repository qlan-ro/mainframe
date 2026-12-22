import { cloudRequester, type CloudTransport } from './cloud';

export type CloudChallenge = {
  userCode: string;
  verificationUri: string;
  deviceCode: string;
  interval: number;
  expiresIn: number;
};

export type CloudGrant = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
};

export function createCloudAuthApi(transport: CloudTransport) {
  const request = cloudRequester(transport);
  return {
    start: () => request<CloudChallenge>('/v1/auth/device', 'POST'),
    poll: (deviceCode: string) => request<CloudGrant>('/v1/auth/token', 'POST', { deviceCode }),
    refresh: (refreshToken: string) => request<CloudGrant>('/v1/auth/refresh', 'POST', { refreshToken }),
    signOut: () => request<null>('/v1/auth/sign-out', 'POST'),
    signOutEverywhere: () => request<null>('/v1/auth/sign-out-everywhere', 'POST'),
  };
}
