import type { AccessRuleType } from '@ownstream/shared';

export type RuleSettings = Record<string, unknown>;

interface RuleText {
  label: string;
  hint: string;
  /** False when the rule is only on or off. */
  fields: boolean;
  /** Settings for a new rule. */
  start(): RuleSettings;
  summary(settings: RuleSettings): string;
}

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi';

export const RULE_TYPES: readonly AccessRuleType[] = ['require_approval', 'allowed_hours', 'idle_timeout', 'block_unknown_network'];

export const RULES: Record<AccessRuleType, RuleText> = {
  require_approval: {
    label: 'Ask at the PC first',
    hint: 'Someone at the PC has to accept every session',
    fields: false,
    start: () => ({ enabled: true }),
    summary: () => '',
  },
  allowed_hours: {
    label: 'Only at certain hours',
    hint: 'Sessions are refused outside these hours',
    fields: true,
    start: () => ({ start: '08:00', end: '23:00', timezone: browserTimezone() }),
    summary: (s) => `From ${String(s.start)} to ${String(s.end)}, ${String(s.timezone).replace('_', ' ')} time`,
  },
  idle_timeout: {
    label: 'End a session when nobody is using it',
    hint: 'After some time without keyboard, mouse or controller input',
    fields: true,
    start: () => ({ minutes: 30 }),
    summary: (s) => `After ${String(s.minutes)} minutes`,
  },
  block_unknown_network: {
    label: 'Only from networks I know',
    hint: 'Sessions from any other internet address are refused',
    fields: true,
    start: () => ({ networks: [] }),
    summary: (s) => (Array.isArray(s.networks) ? s.networks.join(', ') : ''),
  },
};
