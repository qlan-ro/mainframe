import type { CloudInvitation, CloudProject, cloudRequester } from './cloud';
import type { Device } from './cloud-relay';

function split(link: string) {
  const match = /^(mainframe:\/\/invite#[\w-]{43})\.([\w-]{43})$/.exec(link);
  if (!match) throw new Error('Ask the project owner for the complete invitation link.');
  return { link: match[1]!, fingerprint: match[2]! };
}

export function invitations(request: ReturnType<typeof cloudRequester>, device?: Device) {
  function local() {
    if (!device) throw new Error('Open the invitation in Mainframe on this computer.');
    return device;
  }
  async function previewInvitation(link: string) {
    return request<CloudInvitation>('/v1/invitations/preview', 'POST', { link: split(link).link });
  }
  return {
    previewInvitation,
    async invite(id: string) {
      if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
      const { publicKey, fingerprint } = await local().identity();
      const path = `/v1/projects/${encodeURIComponent(id)}/invitations`;
      const result = await request<CloudInvitation & { link: string }>(path, 'POST', { publicKey });
      const link = `${result.link}.${fingerprint}`;
      split(link);
      if (result.inviter.publicKey !== publicKey) throw new Error('Cloud returned a different device key.');
      return { ...result, link };
    },
    async accept(link: string) {
      const parsed = split(link);
      const { inviter } = await previewInvitation(link);
      await local().verify(inviter, parsed.fingerprint);
      return request<CloudProject>('/v1/invitations/accept', 'POST', { link: parsed.link });
    },
    async decline(link: string) {
      return request<null>('/v1/invitations/decline', 'POST', { link: split(link).link });
    },
  };
}
