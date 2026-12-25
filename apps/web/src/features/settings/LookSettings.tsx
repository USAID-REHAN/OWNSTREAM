import { Effects, THEME_NAMES, THEMES } from '@ownstream/look';
import type { CSSProperties } from 'react';
import { preferences, setPreferences } from '@/lib/preferences';
import { useStore } from '@/lib/store';
import { Select } from '@/ui/controls';
import { Panel } from '@/ui/layout';

export function LookSettings() {
  const { theme, effects } = useStore(preferences);
  return (
    <Panel title="Appearance">
      <fieldset className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
        <legend className="sr-only">Colours</legend>
        {THEME_NAMES.map((name) => (
          <label key={name} className="theme-card min-w-0 wrap-anywhere has-focus-visible:outline-2 has-focus-visible:outline-offset-3 max-sm:[&_i]:h-9" style={{ '--a': THEMES[name].ai, '--b': THEMES[name].play } as CSSProperties}>
            <i />
            <span>
              <input type="radio" name="theme" className="sr-only" checked={theme === name} onChange={() => setPreferences({ theme: name })} />
              {THEMES[name].name}
            </span>
          </label>
        ))}
      </fieldset>
      <Select
        label="3D picture"
        className="max-w-sm"
        value={effects}
        onChange={(event) => setPreferences({ effects: event.target.value as Effects })}
        hint="It rests by itself when you read or play. Turn it off on a slow computer."
      >
        <option value="full">Moving</option>
        <option value="still">Standing still</option>
        <option value="off">Off</option>
      </Select>
    </Panel>
  );
}
