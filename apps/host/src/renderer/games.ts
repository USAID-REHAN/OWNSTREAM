import { isTitleCover, LAUNCH_TYPES, LaunchType, launchTargetError } from '@ownstream/shared';
import type { FoundGame } from '../core/games/game-finder';
import type { GameMatch, LibraryGame } from '../core/games/library';
import type { WindowState } from '../main/window-api';
import { button, command, confirmThen, create, get, host, once, send, showMessage, syncList } from './dom';
import { sameTitle, showDirectionMarks } from './format';

/** The Games page has four views. Only one is on the page at a time. */
type View =
  | { name: 'library' }
  | { name: 'add' }
  /** "Is this the game?", before it is added. */
  | { name: 'match'; game: FoundGame; match: GameMatch | null }
  | { name: 'edit'; id: string };

const LAUNCH_NAMES: Record<LaunchType, string> = {
  exe: 'A program on this PC',
  steam: 'Steam link',
  epic: 'Epic Games link',
  command: 'A program with options',
};
const LAUNCH_HINTS: Record<LaunchType, string> = {
  exe: 'D:\\Games\\Mafia\\mafia.exe',
  steam: 'steam://rungameid/50130',
  epic: 'com.epicgames.launcher://apps/...?action=launch&silent=true',
  command: 'start "" "D:\\Games\\Mafia\\mafia.exe" -fullscreen',
};
/** The server allows 60 searches in a minute; a full page of found games must leave some for the person. */
const MAX_LOOKUPS = 20;

const page = get('page-games');
let view: View = { name: 'library' };
let state: WindowState;
let found: FoundGame[] | null = null;
/** What the search said about a found game, by its launch target. */
const matches = new Map<string, GameMatch | null>();
/** A picture that has arrived, by its address. */
const pictures = new Map<string, Promise<string | null>>();

export function renderGames(next: WindowState): void {
  const before = state?.library;
  state = next;
  if (page.childElementCount === 0) draw();
  else if (view.name === 'library') fillLibrary();
  else if (view.name === 'add' && before !== next.library) fillFound();
}

/** The Games tab was pressed again: back to the list, from wherever the person is. */
export function showLibrary(): void {
  if (view.name !== 'library') go({ name: 'library' });
}

/** A file was dropped somewhere on the window, or chosen. */
export function offerFile(answer: FoundGame | { problem: string } | null): void {
  if (!answer) return;
  if ('problem' in answer) {
    showMessage('error', answer.problem);
    return;
  }
  void offer(answer);
}

function go(next: View): void {
  view = next;
  showMessage('error', null);
  draw();
  get('content').scrollTop = 0;
  page.querySelector<HTMLElement>('h2')?.focus();
}

function draw(): void {
  const views: Record<View['name'], () => HTMLElement[]> = {
    library: drawLibrary,
    add: drawAdd,
    match: () => drawMatch(view as View & { name: 'match' }),
    edit: () => drawEdit(view as View & { name: 'edit' }),
  };
  page.replaceChildren(...views[view.name]());
  if (view.name === 'library') fillLibrary();
  if (view.name === 'add') fillFound();
}

function head(title: string, ...buttons: HTMLElement[]): HTMLElement {
  const row = create('div', 'head');
  const heading = create('h2', 'title', title);
  heading.tabIndex = -1;
  row.append(heading, ...buttons);
  return row;
}

const backTo = (name: 'library' | 'add') => button('Back', 'btn btn-quiet btn-small', () => go({ name }));

// ---- The library -----------------------------------------------------------------------------------------

function drawLibrary(): HTMLElement[] {
  const list = create('ul', 'games');
  list.id = 'game-list';
  const note = create('p', 'lead');
  note.id = 'games-note';
  return [head('Games on this PC', button('Add a game', 'btn', openAdd)), note, list];
}

function fillLibrary(): void {
  const { games, loaded, problem } = state.library;
  const note =
    loaded && games.length === 0
      ? 'No games yet. Add one and it appears on your website, ready to play.'
      : problem && !loaded
        ? problem
        : !loaded
          ? state.server === 'paused'
            ? 'Sharing is paused. Resume it to see your games.'
            : 'Loading your games...'
          : null;
  showMessage('games-note', note);
  syncList(get('game-list'), games, (game) => JSON.stringify([game.id, game.title, game.coverUrl, game.launchTarget]), (game) => {
    const item = create('li');
    const card = button('', 'game', () => go({ name: 'edit', id: game.id }));
    card.classList.add('case-turns');
    const text = [game.genres[0], game.released?.slice(0, 4)].filter(Boolean).join(', ');
    card.append(coverOf(game), create('b', '', game.title), create('small', 'soft', game.launchTarget ? text : 'Choose how it starts'));
    // A button of its own next to the card, because a button cannot sit inside another one.
    const remove = button('', 'remove-game', () => askRemove(game));
    remove.title = `Remove ${game.title}`;
    remove.setAttribute('aria-label', `Remove ${game.title} from my games`);
    item.classList.add('game-item');
    item.append(card, remove);
    return item;
  });
}

/** The case of a game. The picture arrives a moment later; without one the case shows the name. */
function coverOf({ title, coverUrl }: { title: string; coverUrl: string | null }): HTMLElement {
  const outer = create('span', 'case');
  const front = create('span', 'case-front');
  outer.append(front);
  const name = create('span', 'case-name', title);
  name.setAttribute('aria-hidden', 'true');
  front.append(name);
  if (coverUrl) {
    void picture(coverUrl).then((data) => {
      if (!data) return;
      const image = create('img');
      image.alt = '';
      image.src = data;
      front.prepend(image);
      if (isTitleCover(coverUrl)) name.remove();
    });
  }
  return outer;
}

function picture(url: string): Promise<string | null> {
  let work = pictures.get(url);
  if (!work) {
    work = host.ask({ ask: 'cover', url }).catch(() => null);
    pictures.set(url, work);
    // No connection right now is no reason to show no picture until the next start.
    void work.then((data) => data ?? pictures.delete(url));
  }
  return work;
}

// ---- Adding ------------------------------------------------------------------------------------------------

function openAdd(): void {
  go({ name: 'add' });
  void lookAround();
}

/** Finds the games on this PC, then looks up the name and cover of each one. */
async function lookAround(): Promise<void> {
  found = null;
  fillFound();
  const games = await host.ask({ ask: 'find_games' }).catch(() => []);
  found = games;
  fillFound();
  for (const game of games.filter((g) => !isAdded(g)).slice(0, MAX_LOOKUPS)) {
    if (view.name !== 'add' || matches.has(game.launchTarget)) continue;
    const answer = await host.ask({ ask: 'search', text: game.title }).catch(() => null);
    if (!answer || 'problem' in answer) continue;
    matches.set(game.launchTarget, best(game.title, answer.results));
    fillFound();
  }
}

/** The same name first; otherwise the first result, which the person has to confirm. */
const best = (title: string, results: GameMatch[]): GameMatch | null => results.find((r) => sameTitle(r.title, title)) ?? results[0] ?? null;

function isAdded(game: FoundGame): boolean {
  const target = game.launchTarget.toLowerCase();
  const match = matches.get(game.launchTarget);
  const names = match && sameTitle(match.title, game.title) ? [game.title, match.title] : [game.title];
  return state.library.games.some((g) => g.launchTarget?.toLowerCase() === target || names.some((name) => sameTitle(g.title, name)));
}

function drawAdd(): HTMLElement[] {
  const slot = button('', 'slot', async () => offerFile(await host.ask({ ask: 'choose_game' }).catch(() => null)));
  const ghost = create('span', 'ghost');
  ghost.append(create('i'));
  const text = create('span');
  text.append(create('b', '', 'Drop a game or its shortcut here'), create('span', 'soft', 'or click to choose the file'));
  slot.append(ghost, text);

  const list = create('ul', 'found');
  list.id = 'found-list';
  const note = create('p', 'soft');
  note.id = 'found-note';
  const other = button('Type a Steam link, an Epic link or a program with options', 'link', () =>
    go({ name: 'match', game: { title: '', launch: 'steam', launchTarget: '', from: '' }, match: null }),
  );
  return [head('Add a game', backTo('library')), slot, create('h3', '', 'Found on this PC'), note, list, other];
}

function fillFound(): void {
  if (view.name !== 'add' || !document.getElementById('found-list')) return;
  showMessage(
    'found-note',
    found === null
      ? 'Looking in Steam, Epic Games, GOG and your games folders...'
      : found.length === 0
        ? 'Nothing found. Drop a file above, or add your games folder in Settings.'
        : null,
  );
  const keyOf = (game: FoundGame) => JSON.stringify([game.launchTarget, isAdded(game), matches.get(game.launchTarget)?.rawgId]);
  syncList(get('found-list'), found ?? [], keyOf, makeFound);
}

function makeFound(game: FoundGame): HTMLElement {
  const item = create('li');
  const match = matches.get(game.launchTarget) ?? null;
  const sure = match !== null && sameTitle(match.title, game.title);
  const text = create('div');
  text.append(create('b', '', sure ? match.title : game.title), create('small', 'soft', game.from));
  item.append(coverOf({ title: '', coverUrl: match?.coverUrl ?? null }), text);
  if (isAdded(game)) {
    item.append(create('span', 'soft', 'Added'));
    return item;
  }
  const add = button('Add', 'btn btn-quiet btn-small', () =>
    // The name is the same, so there is nothing to ask. Otherwise the person has a look first.
    sure ? once(add, () => command({ cmd: 'add_game', game: { title: match.title, rawgId: match.rawgId, launch: game.launch, launchTarget: game.launchTarget } })) : offer(game),
  );
  add.setAttribute('aria-label', `Add ${game.title}`);
  item.append(add);
  return item;
}

/** Looks for the game online and asks whether it is the right one. */
async function offer(game: FoundGame): Promise<void> {
  let match = matches.get(game.launchTarget);
  if (match === undefined) {
    const answer = await host.ask({ ask: 'search', text: game.title }).catch(() => null);
    match = answer && 'results' in answer ? best(game.title, answer.results) : null;
  }
  openGames();
  go({ name: 'match', game, match });
}

/** Set by the page: shows the Games tab. */
let openGames = (): void => undefined;
export const onGamesWanted = (open: () => void): void => void (openGames = open);

function drawMatch({ game, match }: View & { name: 'match' }): HTMLElement[] {
  const manual = game.launchTarget === '';
  const launch = manual ? launchFields('steam', '') : null;
  const title = match?.title ?? game.title;

  const text = create('div', 'match-text');
  if (title) text.append(create('h3', 'big', title));
  if (match?.released) text.append(create('p', 'soft', `Released ${match.released.slice(0, 4)}`));
  if (!match && title) text.append(create('p', 'soft', 'No cover found under this name. Search for it, or add it as it is.'));
  if (launch) text.append(launch.element);
  else text.append(facts([['Starts with', showDirectionMarks(game.launchTarget)], ['Appears on', 'Your website, ready to play']]));

  const add = button('Add to my games', 'btn', () =>
    once(add, async () => {
      const target = launch ? launch.read() : { launch: game.launch, launchTarget: game.launchTarget };
      if (!title) return showMessage('error', 'Search for the game first, so it gets its name and cover.');
      const worked = await command({ cmd: 'add_game', game: { title, ...(match ? { rawgId: match.rawgId } : {}), ...target } });
      if (worked) go({ name: 'library' });
    }),
  );
  const buttons = create('div', 'buttons');
  buttons.append(add);
  text.append(buttons);

  const row = create('div', 'match');
  row.append(coverOf({ title, coverUrl: match?.coverUrl ?? null }), text);
  const finder = search(game.title, match ? 'Not the right game? Search for it' : 'Search for the game', (other) => go({ name: 'match', game, match: other }));
  return [head(manual ? 'Add a game with a link' : 'Is this the game?', backTo('add')), row, finder];
}

function facts(rows: [name: string, value: string][]): HTMLElement {
  const list = create('dl', 'facts');
  for (const [name, value] of rows) list.append(create('dt', 'soft', name), create('dd', '', value));
  return list;
}

/** A search field with its results below. */
function search(start: string, label: string, onChoose: (match: GameMatch) => void): HTMLElement {
  const form = create('form', 'search');
  const field = labelled(label, create('input', 'well'));
  field.input.type = 'search';
  field.input.value = start;
  field.input.maxLength = 100;
  const submit = create('button', 'btn btn-quiet', 'Search');
  const note = create('p', 'soft');
  note.setAttribute('role', 'status');
  const list = create('ul', 'found');
  const row = create('div', 'search-row');
  row.append(field.element, submit);
  form.append(row, note, list);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = field.input.value.trim();
    if (!text) return;
    void once(submit, async () => {
      const answer = await host.ask({ ask: 'search', text }).catch(() => ({ problem: 'The search did not work. Please try again.' }));
      const results = 'results' in answer ? answer.results : [];
      note.textContent = 'problem' in answer ? answer.problem : results.length === 0 ? 'No game found under this name.' : '';
      syncList(list, results, (r) => String(r.rawgId), (result) => {
        const item = create('li');
        const text = create('div');
        text.append(create('b', '', result.title), create('small', 'soft', result.released?.slice(0, 4) ?? 'No date'));
        const choose = button('Choose', 'btn btn-quiet btn-small', () => onChoose(result));
        choose.setAttribute('aria-label', `Choose ${result.title}`);
        item.append(coverOf({ title: '', coverUrl: result.coverUrl }), text, choose);
        return item;
      });
    });
  });
  return form;
}

// ---- One game ------------------------------------------------------------------------------------------------

function drawEdit({ id }: View & { name: 'edit' }): HTMLElement[] {
  const game = state.library.games.find((g) => g.id === id);
  if (!game) return [head('This game is gone', backTo('library'))];

  const title = labelled('Name', create('input', 'well'));
  title.input.value = game.title;
  title.input.maxLength = 120;
  const launch = launchFields(game.launch, game.launchTarget ?? '');
  const save = create('button', 'btn', 'Save');
  const remove = button('Remove from my games', 'btn btn-danger', () => askRemove(game));
  const buttons = create('div', 'buttons');
  buttons.append(save, remove);

  const form = create('form', 'match-text');
  form.append(title.element, launch.element, buttons);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void once(save, async () => {
      const change = { ...(title.input.value.trim() === game.title ? {} : { title: title.input.value.trim() }), ...launch.read() };
      if (await command({ cmd: 'change_game', id, change })) go({ name: 'library' });
    });
  });
  const row = create('div', 'match');
  row.append(coverOf(game), form);
  const finder = search(game.title, 'Wrong cover? Search for the right game', (match) => {
    void command({ cmd: 'change_game', id, change: { rawgId: match.rawgId, title: match.title } }).then((worked) => worked && go({ name: 'library' }));
  });
  return [head(game.title, backTo('library')), row, finder];
}

function askRemove(game: LibraryGame): void {
  confirmThen(
    { title: `Remove ${game.title}?`, text: 'It disappears from your website, with its notes. The game itself stays on this PC.', yes: 'Remove' },
    async () => {
      const problem = await host.command({ cmd: 'remove_game', id: game.id });
      if (!problem) go({ name: 'library' });
      return problem;
    },
  );
}

// ---- Fields ----------------------------------------------------------------------------------------------------

function labelled<T extends HTMLInputElement | HTMLSelectElement>(text: string, input: T): { element: HTMLElement; input: T } {
  const element = create('label', 'field');
  element.append(create('span', '', text), input);
  return { element, input };
}

/** How a game starts: a kind and its target, with a button for the file. */
function launchFields(launch: LaunchType, target: string): { element: HTMLElement; read: () => { launch: LaunchType; launchTarget: string } } {
  const kind = labelled('Starts with', create('select', 'well'));
  for (const type of LAUNCH_TYPES) kind.input.append(new Option(LAUNCH_NAMES[type], type, false, type === launch));
  const field = labelled('Program or link', create('input', 'well'));
  field.input.value = target;
  field.input.maxLength = 500;
  field.input.spellcheck = false;
  const problem = create('p', 'bad small');
  const pick = button('Choose the file', 'btn btn-quiet btn-small', async () => {
    const answer = await host.ask({ ask: 'choose_game' }).catch(() => null);
    if (!answer) return;
    if ('problem' in answer) {
      problem.textContent = answer.problem;
      return;
    }
    kind.input.value = answer.launch;
    field.input.value = answer.launchTarget;
    check();
  });
  const check = () => {
    const type = kind.input.value as LaunchType;
    field.input.placeholder = LAUNCH_HINTS[type];
    problem.textContent = field.input.value.trim() ? (launchTargetError(type, field.input.value.trim()) ?? '') : '';
  };
  kind.input.addEventListener('change', check);
  field.input.addEventListener('change', check);
  check();
  const element = create('div', 'fields');
  element.append(kind.element, field.element, problem, pick);
  return { element, read: () => ({ launch: kind.input.value as LaunchType, launchTarget: field.input.value.trim() }) };
}

// ---- Dropping a file anywhere on the window --------------------------------------------------------------------

export function acceptDrops(allowed: () => boolean): void {
  const overlay = get('drop');
  let depth = 0;
  const over = (visible: boolean) => (overlay.hidden = !visible);
  addEventListener('dragenter', (event) => {
    event.preventDefault();
    depth += 1;
    over(allowed() && Boolean(event.dataTransfer?.types.includes('Files')));
  });
  addEventListener('dragleave', () => {
    depth -= 1;
    if (depth <= 0) over(false);
  });
  addEventListener('dragover', (event) => event.preventDefault());
  addEventListener('drop', (event) => {
    event.preventDefault();
    depth = 0;
    over(false);
    const file = event.dataTransfer?.files[0];
    const path = file && allowed() ? host.pathOf(file) : '';
    if (path) void host.ask({ ask: 'read_file', path }).then(offerFile, () => void send(Promise.resolve('This file could not be read')));
  });
}
