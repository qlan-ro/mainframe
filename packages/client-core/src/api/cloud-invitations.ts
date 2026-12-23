import type { CloudInvitation, CloudProfile, CloudProject, cloudRequester } from './cloud';
import type { Device, PeerIds } from './cloud-relay';

type Proven = CloudInvitation & { proof: string };
type Preview = Proven & { invitee: PeerIds };

/** Everything after the dot stays on this device: Cloud never receives it. */
function split(link: string) {
  const match = /^(mainframe:\/\/invite#[\w-]{43})\.([\w-]{43})$/.exec(link);
  if (!match) throw new Error('Ask the project owner for the complete invitation link.');
  return { link: match[1]!, secret: match[2]! };
}

function segment(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

export function invitations(request: ReturnType<typeof cloudRequester>, device?: Device) {
  function local() {
    if (!device) throw new Error('Open the invitation in Mainframe on this computer.');
    return device;
  }
  async function preview(link: string) {
    return request<Preview>('/v1/invitations/preview', 'POST', { link });
  }
  async function create(id: string, inviter: PeerIds) {
    const { publicKey, secret, proof } = await local().invite({ projectId: id, inviter });
    try {
      const path = `/v1/projects/${segment(id)}/invitations`;
      const result = await request<Proven & { link: string }>(path, 'POST', { publicKey, proof });
      const link = `${result.link}.${secret}`;
      split(link);
      const { userId, membershipId, publicKey: key } = result.inviter;
      if (key !== publicKey || userId !== inviter.userId || membershipId !== inviter.membershipId)
        throw new Error('Cloud returned a different inviter.');
      return { ...result, link };
    } catch (error) {
      await local().forget(proof);
      throw error;
    }
  }
  return {
    previewInvitation: async (link: string): Promise<CloudInvitation> => preview(split(link).link),
    async invite(id: string) {
      const path = `/v1/projects/${segment(id)}`;
      local();
      const [me, project] = await Promise.all([request<CloudProfile>('/v1/me'), request<CloudProject>(path)]);
      return create(id, { userId: me.id, membershipId: project.membershipId });
    },
    async accept(link: string) {
      const parsed = split(link);
      const { projectId, inviter, invitee, proof } = await preview(parsed.link);
      const reply = await local().accept({ projectId, inviter, invitee, proof, secret: parsed.secret });
      return request<CloudProject>('/v1/invitations/accept', 'POST', { link: parsed.link, ...reply });
    },
    async decline(link: string) {
      return request<null>('/v1/invitations/decline', 'POST', { link: split(link).link });
    },
    async revoke(id: string, invitation: string) {
      const base = `/v1/projects/${segment(id)}/invitations`;
      if (device) {
        const listed = (await request<Proven[]>(base)).find((item) => item.id === invitation);
        if (listed) await device.forget(listed.proof);
      }
      return request<null>(`${base}/${segment(invitation)}`, 'DELETE');
    },
  };
}
