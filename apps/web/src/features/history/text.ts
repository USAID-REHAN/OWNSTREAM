import type { Tone } from '@/ui/feedback';

export type Group = 'pc' | 'session' | 'agent' | 'rule' | 'account';

export const GROUPS: Record<Group, string> = {
  pc: 'PCs',
  session: 'Game sessions',
  agent: 'Agent',
  rule: 'Rules and alerts',
  account: 'Account',
};

interface Meaning {
  text: string;
  group: Group;
  /** Something was refused. */
  tone?: Tone;
}

const MEANINGS: Record<string, Meaning> = {
  'device.pair_claimed': { text: 'A pairing code was entered', group: 'pc' },
  'device.paired': { text: 'A PC was paired', group: 'pc' },
  'device.renamed': { text: 'A PC was renamed', group: 'pc' },
  'device.unpaired': { text: 'A PC was unpaired', group: 'pc' },
  'session.requested': { text: 'A game session was asked for', group: 'session' },
  'session.refused': { text: 'An access rule refused a session', group: 'session', tone: 'bad' },
  'session.rejected': { text: 'The PC refused a session', group: 'session', tone: 'bad' },
  'session.started': { text: 'A game session started', group: 'session' },
  'session.ended': { text: 'A game session ended', group: 'session' },
  'session.failed': { text: 'A game session failed', group: 'session', tone: 'bad' },
  'session.updated': { text: 'A session was ended or its note was changed', group: 'session' },
  'session.deleted': { text: 'A session was deleted from the history', group: 'session' },
  'agent.approved': { text: 'A step of the agent was approved', group: 'agent' },
  'agent.rejected': { text: 'A step of the agent was turned down', group: 'agent', tone: 'bad' },
  'agent.refused_tool': { text: 'The PC refused a tool that the agent may not use', group: 'agent', tone: 'bad' },
  'agent.refused_path': { text: 'The PC stopped the agent from leaving its folder', group: 'agent', tone: 'bad' },
  'access_rule.created': { text: 'An access rule was added', group: 'rule' },
  'access_rule.updated': { text: 'An access rule was changed', group: 'rule' },
  'access_rule.deleted': { text: 'An access rule was deleted', group: 'rule' },
  'alert_rule.created': { text: 'An alert was added', group: 'rule' },
  'alert_rule.updated': { text: 'An alert was changed', group: 'rule' },
  'alert_rule.deleted': { text: 'An alert was deleted', group: 'rule' },
  'personas.starters_created': { text: 'The starter personas were added', group: 'account' },
  'telegram.link_code_created': { text: 'A code to link Telegram was made', group: 'account' },
  'telegram.linked': { text: 'Telegram was linked', group: 'account' },
  'telegram.unlinked': { text: 'Telegram was unlinked', group: 'account' },
};

/** The server may be newer than this page, so an action without a text is shown in words made from its name. */
export function meaningOf(action: string): Meaning {
  if (MEANINGS[action]) return MEANINGS[action];
  if (action.startsWith('realtime.denied')) return { text: 'A connection asked for something that is not yours', group: 'account', tone: 'bad' };
  const words = action.replace(/[._:]+/g, ' ');
  return { text: words.charAt(0).toUpperCase() + words.slice(1), group: 'account' };
}
