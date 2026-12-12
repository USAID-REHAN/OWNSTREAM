import type { AccessRuleType } from '@ownstream/shared';
import { useState } from 'react';
import { useAccessRules, useResource } from '@/api/hooks';
import type { AccessRule } from '@/api/types';
import { Button, Switch } from '@/ui/controls';
import { ErrorNotice, Loading, toast, toastError } from '@/ui/feedback';
import { Panel } from '@/ui/layout';
import { RuleDialog } from './RuleDialog';
import { RULE_TYPES, RULES, RuleSettings } from './rules';

type RuleInput = { ruleType: AccessRuleType; settings: RuleSettings; enabled: boolean };

/** One card per rule. The server checks them before every session. */
export function AccessRulesPanel() {
  const { data: rules, error, isPending, refetch } = useAccessRules();
  const { create, update } = useResource<AccessRule, RuleInput, Partial<Omit<RuleInput, 'ruleType'>>>('access-rules');
  const [editing, setEditing] = useState<AccessRuleType | null>(null);
  const ruleOf = (type: AccessRuleType) => rules?.find((rule) => rule.ruleType === type);

  const save = (type: AccessRuleType, settings: RuleSettings) => {
    const rule = ruleOf(type);
    const onSuccess = () => {
      toast('Rule saved');
      setEditing(null);
    };
    if (rule) update.mutate({ id: rule.id, settings, enabled: true }, { onSuccess });
    else create.mutate({ ruleType: type, settings, enabled: true }, { onSuccess });
  };

  const toggle = (type: AccessRuleType, enabled: boolean) => {
    const rule = ruleOf(type);
    if (rule) return update.mutate({ id: rule.id, enabled }, { onError: toastError });
    // A rule with nothing to fill in can be turned on at once. The others open their form first.
    if (!RULES[type].fields) return create.mutate({ ruleType: type, settings: RULES[type].start(), enabled }, { onError: toastError });
    setEditing(type);
  };
  const saving = create.isPending || update.isPending;

  return (
    <Panel title="Access rules">
      <p className="mb-5 text-muted">Checked every time a game or the desktop is opened. They do not affect AI chat.</p>
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={4} />}
      {rules && (
        <div className="space-y-4">
          {RULE_TYPES.map((type) => {
            const rule = ruleOf(type);
            const { label, hint, fields, summary } = RULES[type];
            return (
              <div key={type} className="rounded-xl border border-line p-4">
                <Switch label={label} hint={hint} checked={rule?.enabled ?? false} disabled={saving} onChange={(next) => toggle(type, next)} />
                {rule && fields && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                    <p className="min-w-0 text-sm wrap-anywhere">{summary(rule.settings)}</p>
                    <Button small look="quiet" aria-label={`Change: ${label}`} onClick={() => setEditing(type)}>
                      Change
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {editing && (
        <RuleDialog
          key={editing}
          type={editing}
          settings={ruleOf(editing)?.settings as RuleSettings | undefined}
          busy={saving}
          error={create.error ?? update.error}
          onSave={(settings) => save(editing, settings)}
          onClose={() => setEditing(null)}
        />
      )}
    </Panel>
  );
}
