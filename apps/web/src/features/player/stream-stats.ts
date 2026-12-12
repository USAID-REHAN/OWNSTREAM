/** Counters of the video track at one moment. The difference between two moments gives a speed. */
export interface StatsSample {
  at: number;
  bytes: number;
  frames: number;
}

interface VideoStats {
  type: string;
  kind?: string;
  timestamp: number;
  bytesReceived?: number;
  framesDecoded?: number;
  selectedCandidatePairId?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  candidateType?: string;
}

export function readStats(report: RTCStatsReport, last: StatsSample | null) {
  const stats = new Map<string, VideoStats>();
  report.forEach((value: VideoStats, id) => stats.set(id, value));
  const all = [...stats.values()];

  const video = all.find((s) => s.type === 'inbound-rtp' && s.kind === 'video');
  const sample = video ? { at: video.timestamp, bytes: video.bytesReceived ?? 0, frames: video.framesDecoded ?? 0 } : null;
  const seconds = sample && last ? (sample.at - last.at) / 1000 : 0;

  const pair = stats.get(all.find((s) => s.type === 'transport')?.selectedCandidatePairId ?? '');
  const relayed = [pair?.localCandidateId, pair?.remoteCandidateId].some((id) => stats.get(id ?? '')?.candidateType === 'relay');

  return {
    fps: sample && last && seconds > 0 ? Math.round((sample.frames - last.frames) / seconds) : null,
    mbps: sample && last && seconds > 0 ? ((sample.bytes - last.bytes) * 8) / seconds / 1_000_000 : null,
    relayed,
    sample,
  };
}
