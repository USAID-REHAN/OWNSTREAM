import type { ApprovalView } from '../core/approvals';
import type { HostCommand } from '../core/host-state';
import type { ShellAction, WindowApi, WindowState } from '../main/window-api';
import { clock, countdown, grouped, showDirectionMarks } from './format';

// The page only shows the state it gets and sends commands back. Text from the website is always set
// with textContent, so it can never become part of the page.
declare global {
  interface Window {
    ownstream: WindowApi;
  }
}

const host = window.ownstream;

/** The window can jump to the front by itself, so a click or key meant for a game must not answer a question. */
const SAFE_CLICK_MS = 800;

function get<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no element "${id}"`);
  return element as T;
}

function create<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

/** Changes the text only when it is different, so screen readers do not read it again. */
function setText(id: string, text: string, className?: string): void {
  const element = get(id);
  if (element.textContent !== text) element.textContent = text;
  if (className !== undefined && element.className !== className) element.className = className;
}

function show(id: string, visible: boolean): void {
  get(id).hidden = !visible;
}

/** Shows a message in its own line, or hides the line. */
function showMessage(id: string, text: string | null): void {
  setText(id, text ?? '');
  show(id, text !== null && text !== '');
}

/** Adds and removes only what changed, so a button the user is about to press stays where it is. */
function syncList<T>(list: HTMLElement, items: readonly T[], keyOf: (item: T) => string, make: (item: T) => HTMLElement): void {
  const old = new Map([...list.children].map((child) => [(child as HTMLElement).dataset.key, child as HTMLElement]));
  const wanted = items.map((item) => {
    const key = keyOf(item);
    const element = old.get(key) ?? make(item);
    element.dataset.key = key;
    old.delete(key);
    return element;
  });
  for (const element of old.values()) element.remove();
  wanted.forEach((element, i) => {
    if (list.children[i] !== element) list.insertBefore(element, list.children[i] ?? null);
  });
}

// ---- Commands ----------------------------------------------------------------------------------------

async function send(work: Promise<string | null>, errorLine = 'error'): Promise<boolean> {
  const problem = await work.catch(() => 'Something went wrong. Please try again.');
  showMessage(errorLine, problem);
  return problem === null;
}

const command = (value: HostCommand) => send(host.command(value));
const shell = (value: ShellAction) => send(host.shell(value));

function onClick(id: string, work: () => unknown): void {
  get(id).addEventListener('click', () => void work());
}

/** Keeps a button disabled until its work is done. */
function onClickOnce(id: string, work: () => Promise<unknown>): void {
  const button = get<HTMLButtonElement>(id);
  button.addEventListener('click', () => {
    button.disabled = true;
    void work().finally(() => (button.disabled = false));
  });
}

// ---- The two views -------------------------------------------------------------------------------------

let state: WindowState | null = null;

function render(next: WindowState): void {
  state = next;
  const main = next.view === 'main';
  show('pairing-view', next.view === 'pairing');
  show('main-view', main);
  const paused = next.server === 'paused';
  show('pause', main && !paused);
  show('resume', main && paused);
  show('unpair', main);
  showMessage('notice', next.notice);

  if (next.view === 'pairing') renderPairing(next);
  if (main) renderMain(next);
  renderTimes();
}

function renderPairing({ pairing, server }: WindowState): void {
  const { status, code } = pairing;
  const waking = server === 'waking';
  if (status === 'waiting' && code) {
    setText('code', grouped(code), 'code');
    // Without this a screen reader says "four hundred and eighty two ...".
    get('code').setAttribute('aria-label', [...code].join(' '));
  } else {
    const text =
      status === 'stopped'
        ? 'Nobody used the last codes.'
        : waking
          ? 'Waking up the server. This can take up to a minute.'
          : pairing.problem
            ? 'No code yet'
            : 'Getting a code...';
    setText('code', text, 'code waiting');
    get('code').removeAttribute('aria-label');
  }
  show('code-time', status === 'waiting' && code !== null);
  show('new-code', status === 'stopped');
  showMessage('pairing-problem', pairing.problem);
}

const SERVER: Record<WindowState['server'], [text: string, look: string]> = {
  connected: ['Connected to Ownstream server', 'ok'],
  connecting: ['Connecting to the server...', 'warn'],
  waking: ['Waking up the server. This can take up to a minute.', 'warn'],
  offline: ['The server cannot be reached. Trying again...', 'bad'],
  paused: ['Sharing is paused. Nobody can reach this PC.', 'warn'],
};

const OLLAMA: Record<WindowState['ollama']['state'], [text: string, look: string]> = {
  checking: ['Checking...', 'muted'],
  not_installed: ['Not installed', 'bad'],
  not_running: ['Not running', 'warn'],
  ready: ['Ready', 'ok'],
  loaded: ['Model loaded', 'ok'],
};

function renderMain(next: WindowState): void {
  const [serverText, serverLook] = SERVER[next.server];
  setText('server-text', serverText);
  get('server').className = `server ${serverLook}`;
  setText('device-name', next.device.name);
  setText('owner-name', next.device.ownerName ?? 'Your account');

  syncList(get('approvals'), next.approvals, (a) => a.id, (approval) => {
    // Somebody who scrolled down to the log would not see the question.
    get('content').scrollTop = 0;
    return makeQuestion(approval);
  });
  renderSession(next);
  renderMode(next);
  renderOllama(next);

  const { agent, browsers } = next;
  show('agent', agent !== null);
  if (agent) {
    setText('agent-name', agent.title);
    const waiting = agent.status === 'waiting_approval';
    setText('agent-state', waiting ? 'Waiting for an answer' : `Step ${agent.steps} of ${agent.maxSteps}`, waiting ? 'warn' : 'ok');
  }

  setText(
    'browsers-text',
    browsers.length > 0
      ? 'The same code is shown on the website. If it is different, somebody is reading along: pause sharing.'
      : next.mode === 'streaming'
        ? 'Chat is closed in streaming mode.'
        : 'No browser has an encrypted connection right now.',
  );
  syncList(get('browser-list'), browsers, (b) => b.id, ({ safetyCode, openedAt }) => {
    const item = create('li');
    const code = create('b', '', grouped(safetyCode));
    item.append(code, create('span', 'muted small', `since ${clock(openedAt)}`));
    return item;
  });

  show('activity-empty', next.activity.length === 0);
  syncList(get('activity-list'), next.activity, (entry) => String(entry.id), ({ at, text }) => {
    const item = create('li');
    const time = create('time', '', clock(at));
    time.dateTime = at;
    item.append(time, create('span', '', text));
    return item;
  });

  renderSettings(next);
}

function renderSession({ session }: WindowState): void {
  // While it is being asked, the question above says everything.
  show('session', session !== null && session.status !== 'asking');
  if (!session) return;
  const what = session.gameTitle ?? 'the desktop';
  setText('session-title', session.status === 'active' ? 'Somebody is connected to this PC' : 'Starting the session...');
  setText('session-text', session.status === 'active' && session.startedAt ? `Streaming ${what} since ${clock(session.startedAt)}` : `They asked for ${what}`);
}

function renderMode({ mode, switchingTo }: WindowState): void {
  for (const value of ['streaming', 'ai'] as const) {
    const button = get<HTMLButtonElement>(`mode-${value}`);
    button.setAttribute('aria-pressed', String((switchingTo ?? mode) === value));
    button.disabled = switchingTo !== null;
  }
  setText(
    'mode-note',
    switchingTo
      ? `Switching to ${switchingTo === 'ai' ? 'AI mode' : 'streaming'}...`
      : mode === 'ai'
        ? 'Switching to streaming unloads the AI model, so the game gets all the memory.'
        : 'Switching to AI mode ends the session and loads the model again.',
  );
}

function renderOllama({ ollama }: WindowState): void {
  const running = ollama.state === 'ready' || ollama.state === 'loaded';
  const { download, modelInstalled } = ollama;
  setText('ollama-state', ...OLLAMA[ollama.state]);
  setText('model-name', ollama.model);
  if (!running) setText('model-state', 'Unknown', 'muted');
  else if (download) setText('model-state', download.percent === null ? 'Downloading...' : `${download.percent}%`, 'warn');
  else setText('model-state', modelInstalled ? 'Installed' : 'Missing', modelInstalled ? 'ok' : 'bad');

  const bar = get<HTMLProgressElement>('download-bar');
  bar.hidden = !download;
  if (download?.percent == null) bar.removeAttribute('value');
  else bar.value = download.percent;

  showMessage('ollama-problem', ollama.problem);
  show('get-ollama', ollama.state === 'not_installed');
  show('download-model', running && !modelInstalled && !download);
}

function renderSettings({ startWithWindows, programs, version }: WindowState): void {
  const autostart = get<HTMLInputElement>('autostart');
  autostart.checked = startWithWindows === true;
  autostart.disabled = startWithWindows === null;
  setText('autostart-note', startWithWindows === null ? 'Only works in the installed app.' : 'The app starts in the tray when you sign in to Windows.');

  show('programs-empty', programs.length === 0);
  syncList(get('program-list'), programs, (p) => String(p.id), ({ id, target }) => {
    const item = create('li');
    const button = create('button', '', 'Forget');
    button.type = 'button';
    button.setAttribute('aria-label', `Forget ${target}`);
    button.addEventListener('click', () => void command({ cmd: 'forget_program', id }));
    item.append(create('span', '', showDirectionMarks(target)), button);
    return item;
  });
  setText('version', `Version ${version}`);
}

// ---- Questions -----------------------------------------------------------------------------------------

const APPROVE: Record<ApprovalView['kind'], string> = { session: 'Accept', program: 'Allow', agent: 'Approve' };
const REJECT: Record<ApprovalView['kind'], string> = { session: 'Refuse', program: 'Do not allow', agent: 'Reject' };

function makeQuestion({ id, kind, title, message, detail, expiresAt }: ApprovalView): HTMLElement {
  const card = create('section', 'card question');
  const top = create('div', 'top');
  const time = create('span', 'muted small time-left');
  time.dataset.until = expiresAt;
  // The time changes every second, which nobody wants to hear.
  time.setAttribute('aria-live', 'off');
  top.append(create('h2', '', title), time);
  card.append(top, create('p', '', message));
  card.setAttribute('aria-label', title);

  if (detail) {
    const text = create('pre', '', showDirectionMarks(detail));
    text.tabIndex = 0;
    text.setAttribute('role', 'group');
    text.setAttribute('aria-label', 'Details');
    card.append(text);
  }

  const buttons = create('div', 'buttons');
  const reject = create('button', '', REJECT[kind]);
  const approve = create('button', 'primary', APPROVE[kind]);
  for (const [button, cmd] of [[reject, 'reject'], [approve, 'approve']] as const) {
    button.type = 'button';
    button.disabled = true;
    button.addEventListener('click', () => {
      reject.disabled = approve.disabled = true;
      // When it worked the question disappears. Otherwise it can be answered again.
      void command({ cmd, id }).then((worked) => {
        if (!worked) reject.disabled = approve.disabled = false;
      });
    });
  }
  setTimeout(() => (reject.disabled = approve.disabled = false), SAFE_CLICK_MS);
  buttons.append(reject, approve);
  card.append(buttons);
  return card;
}

/** Everything that counts down. */
function renderTimes(): void {
  if (!state) return;
  const { expiresAt } = state.pairing;
  if (state.view === 'pairing' && expiresAt) setText('code-time', `This code works for ${countdown(expiresAt)}`);
  for (const element of document.querySelectorAll<HTMLElement>('.time-left')) {
    element.textContent = `${countdown(element.dataset.until!)} left`;
  }
}

// ---- Start -----------------------------------------------------------------------------------------------

onClickOnce('new-code', () => command({ cmd: 'new_code' }));
onClickOnce('end-session', () => command({ cmd: 'end_session' }));
onClickOnce('pause', () => command({ cmd: 'pause' }));
onClickOnce('resume', () => command({ cmd: 'resume' }));
onClickOnce('download-model', () => command({ cmd: 'download_model' }));
onClick('mode-streaming', () => state?.mode !== 'streaming' && command({ cmd: 'mode', mode: 'streaming' }));
onClick('mode-ai', () => state?.mode !== 'ai' && command({ cmd: 'mode', mode: 'ai' }));
onClick('minimise', () => shell({ action: 'minimise' }));
onClick('get-ollama', () => shell({ action: 'get_ollama' }));
onClick('open-scripts', () => shell({ action: 'open_scripts' }));
get<HTMLInputElement>('autostart').addEventListener('change', (event) => {
  void shell({ action: 'start_with_windows', enabled: (event.target as HTMLInputElement).checked });
});

const unpairDialog = get<HTMLDialogElement>('unpair-dialog');
onClick('unpair', () => {
  showMessage('unpair-problem', null);
  unpairDialog.showModal();
});
onClick('unpair-no', () => unpairDialog.close());
onClickOnce('unpair-yes', async () => {
  if (await send(host.command({ cmd: 'unpair' }), 'unpair-problem')) unpairDialog.close();
});

host.onState(render);
host.ready();
setInterval(renderTimes, 1000);
