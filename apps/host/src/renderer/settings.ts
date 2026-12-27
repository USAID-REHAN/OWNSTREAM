import { THEME_NAMES, THEMES } from '@ownstream/look';
import { AGENT_FOLDER } from '@ownstream/shared';
import type { Preferences } from '../core/preferences';
import type { WindowState } from '../main/window-api';
import { button, command, confirmThen, create, get, host, shell, syncList } from './dom';
import { showDirectionMarks } from './format';

/** One row of the page: a name with a short explanation, and the control for it. */
interface Row {
  element: HTMLElement;
  update: (state: WindowState) => void;
}

const set = (preferences: Partial<Preferences>) => command({ cmd: 'set', preferences });
let nextId = 0;
const rows: Row[] = [];
let state: WindowState;

export function renderSettings(next: WindowState): void {
  state = next;
  if (rows.length === 0) build();
  for (const row of rows) row.update(next);
}

function build(): void {
  const page = get('page-settings');
  page.append(create('h2', 'title', 'Settings'));
  const section = (title: string, ...content: Row[]) => {
    const part = create('section', 'part');
    const list = create('div', 'rows');
    list.append(...content.map((row) => row.element));
    part.append(create('h3', '', title), list);
    page.append(part);
    rows.push(...content);
  };

  section(
    'Look',
    themes(),
    choice('3D picture', 'It always stands still while somebody plays, so the game gets the graphics card.', 'effects', [
      ['full', 'Moving'],
      ['still', 'Standing still'],
      ['off', 'Off'],
    ]),
  );
  section(
    'When the app starts',
    startWithWindows(),
    choice('Begin in', 'What this PC is ready for after the app starts.', 'startMode', [
      ['ai', 'AI mode'],
      ['streaming', 'Play mode'],
      ['last', 'The mode used last'],
    ]),
    toggle('Keep running when the window is closed', 'The app stays next to the clock and your PC stays reachable.', 'closeToTray'),
  );
  section(
    'Reaching this PC',
    toggle('Ask me before every session', 'Nobody can play until you accept at this PC.', 'askEverySession'),
    idle(),
    toggle('Keep this PC awake', 'Windows does not go to sleep while the website can reach it.', 'keepAwake'),
    toggle('Notifications', 'Windows tells you when a question is waiting for you.', 'notifications'),
  );
  section('Agent', toggle('Allow agent tasks', 'Tasks from your website may work in one folder on this PC, and nowhere else.', 'agent'), {
    element: row('Agent folder', `${AGENT_FOLDER}. Put files here that the agent may use.`, button('Open folder', 'btn btn-quiet btn-small', () => shell({ action: 'open_agent_folder' }))),
    update: () => undefined,
  });
  section(
    'Games',
    toggle('Fit the screen while playing', 'The screen changes to Full HD and the game fills it, so the stream is smooth. Your own size comes back when the session ends.', 'fitScreen'),
    folders(),
    programs(),
  );
  section('This PC', ...account());

  const ai = toggle('Load the model after a game', 'The first answer comes sooner. It uses memory of the graphics card.', 'preloadModel');
  get('ai-settings').append(ai.element);
  rows.push(ai);
}

function row(name: string, hint: string, control: HTMLElement): HTMLElement {
  const element = create('div', 'row');
  const text = create('div');
  const id = `setting-${nextId++}`;
  const label = create('b', '', name);
  label.id = id;
  const small = create('small', 'soft', hint);
  small.id = `${id}-hint`;
  text.append(label, small);
  element.append(text, control);
  if (!(control instanceof HTMLButtonElement)) control.setAttribute('aria-labelledby', id);
  control.setAttribute('aria-describedby', small.id);
  return element;
}

type KeysOf<T> = { [K in keyof Preferences]: Preferences[K] extends T ? K : never }[keyof Preferences];

function toggle(name: string, hint: string, key: KeysOf<boolean>): Row {
  const box = create('input', 'toggle');
  box.type = 'checkbox';
  box.addEventListener('change', () => void set({ [key]: box.checked }));
  return { element: row(name, hint, box), update: ({ preferences }) => (box.checked = preferences[key]) };
}

function choice<K extends 'effects' | 'startMode'>(name: string, hint: string, key: K, options: [Preferences[K], string][]): Row {
  const select = create('select', 'well');
  for (const [value, text] of options) select.append(new Option(text, value));
  select.addEventListener('change', () => void set({ [key]: select.value }));
  return { element: row(name, hint, select), update: ({ preferences }) => (select.value = preferences[key]) };
}

function idle(): Row {
  const select = create('select', 'well');
  for (const [value, text] of [['', 'Only by the rules of the website'], ['10', 'After 10 minutes'], ['30', 'After 30 minutes'], ['60', 'After 1 hour']]) {
    select.append(new Option(text, value));
  }
  select.addEventListener('change', () => void set({ idleMinutes: select.value ? Number(select.value) : null }));
  return {
    element: row('End a session nobody uses', 'Counts the time without a key press or mouse move.', select),
    update: ({ preferences }) => (select.value = String(preferences.idleMinutes ?? '')),
  };
}

function themes(): Row {
  const group = create('div', 'themes');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', 'Colours');
  const cards = THEME_NAMES.map((name) => {
    const card = button(THEMES[name].name, 'theme-card', () => set({ theme: name }));
    card.setAttribute('role', 'radio');
    card.style.setProperty('--a', THEMES[name].ai);
    card.style.setProperty('--b', THEMES[name].play);
    card.prepend(create('i'));
    return { name, card };
  });
  group.append(...cards.map(({ card }) => card));
  // The arrow keys move through a group of choices, as everywhere in Windows.
  group.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = cards.findIndex(({ card }) => card === document.activeElement);
    const { card } = cards[(at + step + cards.length) % cards.length];
    card.focus();
    card.click();
  });
  return {
    element: group,
    update: ({ preferences }) => {
      for (const { name, card } of cards) {
        const chosen = preferences.theme === name;
        card.setAttribute('aria-checked', String(chosen));
        card.tabIndex = chosen ? 0 : -1;
      }
    },
  };
}

function startWithWindows(): Row {
  const box = create('input', 'toggle');
  box.type = 'checkbox';
  box.addEventListener('change', () => void shell({ action: 'start_with_windows', enabled: box.checked }));
  const element = row('Start with Windows', 'The app starts next to the clock when you sign in to Windows.', box);
  return {
    element,
    update: ({ startWithWindows: on }) => {
      box.checked = on === true;
      box.disabled = on === null;
      if (on === null) element.querySelector('small')!.textContent = 'Works only in the installed app.';
    },
  };
}

// ---- Lists ---------------------------------------------------------------------------------------------------

function listRow(name: string, hint: string, control: HTMLElement | null): { element: HTMLElement; list: HTMLElement } {
  const element = create('div', 'list-row');
  const top = create('div', 'row');
  const text = create('div');
  text.append(create('b', '', name), create('small', 'soft', hint));
  top.append(text);
  if (control) top.append(control);
  const list = create('ul', 'plain');
  list.setAttribute('aria-label', name);
  element.append(top, list);
  return { element, list };
}

function removable(text: string, action: string, work: () => unknown): HTMLElement {
  const item = create('li');
  const remove = button(action, 'btn btn-quiet btn-small', work);
  remove.setAttribute('aria-label', `${action} ${text}`);
  item.append(create('span', 'path', showDirectionMarks(text)), remove);
  return item;
}

function folders(): Row {
  const add = button('Add a folder', 'btn btn-quiet btn-small', async () => {
    const folder = await host.ask({ ask: 'choose_folder' }).catch(() => null);
    const { gameFolders } = state.preferences;
    if (folder && !gameFolders.includes(folder)) await set({ gameFolders: [...gameFolders, folder] });
  });
  const { element, list } = listRow('Game folders', 'The website can start only games, and a program counts as a game only in these folders. Steam, Epic Games, GOG and folders called Games are found by themselves.', add);
  return {
    element,
    update: ({ preferences: { gameFolders } }) =>
      syncList(list, gameFolders, (folder) => folder, (folder) =>
        removable(folder, 'Remove', () => set({ gameFolders: state.preferences.gameFolders.filter((f) => f !== folder) })),
      ),
  };
}

function programs(): Row {
  const { element, list } = listRow('Programs the website may start', 'Games you add here are on the list. You are asked about any other program in a folder of games.', null);
  return {
    element,
    update: ({ programs: allowed }) => syncList(list, allowed, (p) => String(p.id), ({ id, target }) => removable(target, 'Forget', () => command({ cmd: 'forget_program', id }))),
  };
}

function account(): Row[] {
  const name = create('span', 'value');
  const owner = create('span', 'value');
  const version = create('span', 'value');
  const unpair = button('Unpair', 'btn btn-danger btn-small', () =>
    confirmThen(
      {
        title: 'Unpair this PC?',
        text: 'The website can no longer reach this PC. Your chats and agent logs are deleted from this PC. You can pair it again with a new code.',
        yes: 'Unpair',
      },
      () => host.command({ cmd: 'unpair' }),
    ),
  );
  const still = () => undefined;
  return [
    { element: row('Name', 'Change it on the Devices page of the website.', name), update: ({ device }) => (name.textContent = device.name) },
    { element: row('Paired with', 'The account that can reach this PC.', owner), update: ({ device }) => (owner.textContent = device.ownerName ?? 'Your account') },
    { element: row('Saved data', 'Your chats and agent logs are stored only here.', button('Open folder', 'btn btn-quiet btn-small', () => shell({ action: 'open_data' }))), update: still },
    { element: row('Unpair this PC', 'Removes it from your account and deletes the chats saved on it.', unpair), update: still },
    { element: row('Version', 'Ownstream Host', version), update: (next) => (version.textContent = next.version) },
  ];
}
