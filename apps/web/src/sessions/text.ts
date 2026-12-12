import type { SessionStatus } from '@ownstream/shared';
import type { StreamProfile } from '@/api/types';

export const SESSION_STATUS: Record<SessionStatus, { label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }> = {
  requested: { label: 'Waiting for the PC', tone: 'warn' },
  active: { label: 'Active', tone: 'good' },
  ended: { label: 'Ended', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'bad' },
  rejected: { label: 'Refused', tone: 'bad' },
};

export const isOpen = (status: SessionStatus): boolean => status === 'requested' || status === 'active';

export function profileSummary(profile: Pick<StreamProfile, 'width' | 'height' | 'frameRate' | 'bitrateKbps'>): string {
  return `${profile.width}x${profile.height}, ${profile.frameRate} FPS, ${Math.round(profile.bitrateKbps / 1000)} Mbps`;
}
