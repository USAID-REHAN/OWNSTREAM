import type { AccessRuleType } from '@ownstream/shared';
import { useState } from 'react';
import { Button, TextArea, TextField } from '@/ui/controls';
import { Dialog, ErrorNotice } from '@/ui/feedback';
import { RULES, RuleSettings } from './rules';

interface Props {
  type: AccessRuleType;
  settings?: RuleSettings;
  busy: boolean;
  error: unknown;
  onSave(settings: RuleSettings): void;
  onClose(): void;
}

export function RuleDialog({ type, settings, busy, error, onSave, onClose }: Props) {
  const [values, setValues] = useState<RuleSettings>(settings ?? RULES[type].start());
  const set = (change: RuleSettings) => setValues({ ...values, ...change });
  const [networks, setNetworks] = useState(Array.isArray(values.networks) ? values.networks.join('\n') : '');

  return (
    <Dialog title={RULES[type].label} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(type === 'block_unknown_network' ? { networks: networks.split(/[\s,]+/).filter(Boolean) } : values);
        }}
      >
        {type === 'allowed_hours' && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <TextField label="From" type="time" required value={String(values.start)} onChange={(event) => set({ start: event.target.value })} />
              <TextField label="To" type="time" required value={String(values.end)} onChange={(event) => set({ end: event.target.value })} />
            </div>
            <p className="text-sm text-muted">
              Times are in {String(values.timezone).replace('_', ' ')}. A range such as 20:00 to 02:00 continues past midnight.
            </p>
          </>
        )}
        {type === 'idle_timeout' && (
          <TextField label="Minutes without input" type="number" required min={5} max={240} value={String(values.minutes)} onChange={(event) => set({ minutes: Number(event.target.value) })} hint="From 5 to 240" />
        )}
        {type === 'block_unknown_network' && (
          <TextArea
            label="Allowed addresses, one per line"
            required
            rows={4}
            value={networks}
            onChange={(event) => setNetworks(event.target.value)}
            placeholder={'203.0.113.7\n198.51.100.0/24'}
            hint='Public IP addresses or ranges. To find yours, search the web for "what is my IP address" on that network.'
          />
        )}
        <ErrorNotice error={error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={busy}>
            Save rule
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
