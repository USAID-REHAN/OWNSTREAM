import { heavyLoadText } from '@ownstream/shared';
import type { ApprovalView } from '../core/approvals';
import type { WindowState } from '../main/window-api';
import { button, command, confirmThen, create, get, host, onClick, onClickOnce, setText, shell, show, showMessage, syncList } from './dom';
import { clock, countdown, grouped, showDirectionMarks } from './format';
import { acceptDrops, onGamesWanted, renderGames, showLibrary } from './games';
import { renderLock } from './lock-switch';
import { renderRoom } from './room';
import { renderSettings } from './settings';

/** The window can jump to the front by itself, so a click or key meant for a game must not answer a question. */
const SAFE_CLICK_MS = 800;
const TABS = ['games', 'ai', 'activity', 'settings'] as const;
type Tab = (typeof TABS)[number];

let state: WindowState | null = null;
let tab: Tab = 'games';

function render(next: WindowState): void {
  state = next;
  const main = next.view === 'main';
  document.body.dataset.view = next.view;
  renderRoom(next);
  show('pairing-view', next.view === 'pairing');
  show('tabs', main);
  show('status', main);
  showMessage('notice', next.notice);
  if (next.view === 'pairing') renderPairing(next);
  if (main) {
    renderStatus(next);
    renderLock(next);
    renderQuestions(next);
    renderGames(next);
    renderModel(next);
    renderActivity(next);
    renderSettings(next);
  }
  renderTabs();
  renderTimes();
}

// ---- Tabs --------------------------------------------------------------------------------------------------

function renderTabs(): void {
  const main = state?.view === 'main';
  for (const name of TABS) {
    const chosen = name === tab;
    const element = get(`tab-${name}`);
    element.setAttribute('aria-selected', String(chosen));
    element.tabIndex = chosen ? 0 : -1;
    show(`page-${name}`, main && chosen);
  }
}

function openTab(name: Tab): void {
  if (tab === name) {
    if (name === 'games') showLibrary();
    return;
  }
  tab = name;
  showMessage('error', null);
  renderTabs();
  get('content').scrollTop = 0;
}

for (const name of TABS) onClick(`tab-${name}`, () => openTab(name));
get('tabs').addEventListener('keydown', ({ key }) => {
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  openTab(TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]);
  get(`tab-${tab}`).focus();
});
onGamesWanted(() => openTab('games'));

// ---- Pairing -------------------------------------------------------------------------------------------------

function renderPairing({ pairing, server }: WindowState): void {
  const { status, code } = pairing;
  const ready = status === 'waiting' && code !== null;
  get('code').className = ready ? 'code' : 'code waiting';
  if (ready) {
    setText('code', grouped(code));
    // Without this a screen reader says "four hundred and eighty two ...".
    get('code').setAttribute('aria-label', [...code].join(' '));
  } else {
    get('code').removeAttribute('aria-label');
    const waking = server === 'waking' ? 'Waking up the server. This can take up to a minute.' : null;
    setText('code', status === 'stopped' ? 'Nobody used the last codes.' : (waking ?? (pairing.problem ? 'No code yet' : 'Getting a code...')));
  }
  show('code-time', ready);
  show('new-code', status === 'stopped');
  showMessage('pairing-problem', pairing.problem);
}

// ---- The left side: what this PC does right now -----------------------------------------------------------------

const SERVER: Record<WindowState['server'], string> = {
  connected: 'connected to the server',
  connecting: 'connecting to the server...',
  waking: 'waking up the server, up to a minute...',
  offline: 'the server cannot be reached, trying again...',
  paused: 'nobody can reach this PC',
};

function headline({ server, session, mode, switchingTo, agent }: WindowState): string {
  if (server === 'paused') return 'Sharing is paused';
  if (session?.status === 'active') return session.gameTitle ? `Playing ${session.gameTitle}` : 'Sharing the desktop';
  if (session?.status === 'starting') return 'Starting the session...';
  if (switchingTo) return switchingTo === 'ai' ? 'Switching to AI mode...' : 'Switching to Play mode...';
  if (server !== 'connected') return 'Not connected';
  if (agent) return 'Working on an agent task';
  return mode === 'ai' ? 'Ready for your questions' : 'Ready to play';
}

function renderStatus(next: WindowState): void {
  const { server, device, session, readings, full, mode, switchingTo } = next;
  setText('status-title', headline(next));
  setText('status-text', session?.startedAt ? `Somebody is connected since ${clock(session.startedAt)}` : `${device.name}, ${SERVER[server]}`);

  const live = server === 'connected' ? readings : null;
  const percent = (value: number | null | undefined) => (value == null ? '–' : `${Math.round(value)}%`);
  setText('reading-gpu', percent(live?.gpu));
  setText('reading-cpu', percent(live?.cpu));
  setText('reading-ram', percent(live?.ram));
  showMessage('load', live && full.length > 0 ? heavyLoadText(full) : null);

  const shown = switchingTo ?? mode;
  get('mode').dataset.mode = shown;
  for (const value of ['streaming', 'ai'] as const) {
    const choice = get<HTMLButtonElement>(`mode-${value}`);
    choice.setAttribute('aria-pressed', String(shown === value));
    choice.disabled = switchingTo !== null;
  }
  const paused = server === 'paused';
  show('end-session', session !== null && session.status !== 'asking');
  show('pause', !paused);
  show('resume', paused);
}

// ---- AI model -----------------------------------------------------------------------------------------------------

const OLLAMA: Record<WindowState['ollama']['state'], string> = {
  checking: 'Looking for Ollama...',
  not_installed: 'Ollama is the program that runs the AI model on your graphics card. Install it once, then come back here.',
  not_running: 'Ollama is installed but not running. Start it from the Windows start menu.',
  ready: 'Ollama is ready. A model is loaded with your first question.',
  loaded: 'A model is loaded on your graphics card and ready to answer.',
};

function renderModel({ ollama }: WindowState): void {
  const { state: now, installed, model, modelInstalled, download, problem } = ollama;
  const running = now === 'ready' || now === 'loaded';
  setText('ollama-text', OLLAMA[now]);
  show('get-ollama', now === 'not_installed');
  show('download-model', running && !modelInstalled && !download);
  setText('download-model', `Download ${model}`);
  showMessage('ollama-problem', problem);

  show('download', download !== null);
  const bar = get<HTMLProgressElement>('download-bar');
  if (download) setText('download-text', `Downloading ${model}${download.percent === null ? '...' : `, ${download.percent}%`}`);
  if (download?.percent == null) bar.removeAttribute('value');
  else bar.value = download.percent;

  show('models', running && installed.length > 0);
  const isChosen = (name: string) => name === model || name === `${model}:latest`;
  syncList(get('model-list'), installed, (name) => name, (name) => {
    const label = create('label', 'model');
    const choice = create('input');
    choice.type = 'radio';
    choice.name = 'model';
    choice.value = name;
    choice.addEventListener('change', () => void command({ cmd: 'set', preferences: { model: name } }));
    label.append(choice, create('span', '', name));
    return label;
  });
  for (const choice of get('model-list').querySelectorAll('input')) choice.checked = isChosen(choice.value);
}

// ---- Activity -------------------------------------------------------------------------------------------------------

function renderActivity({ agent, browsers, mode, activity }: WindowState): void {
  show('agent', agent !== null);
  if (agent) {
    setText('agent-name', agent.title);
    setText('agent-state', agent.status === 'waiting_approval' ? 'is waiting for an answer' : `step ${agent.steps} of ${agent.maxSteps}`);
  }
  setText(
    'browsers-text',
    browsers.length > 0
      ? 'The same code is shown on the website. If it is different, somebody is reading along: pause sharing.'
      : mode === 'streaming'
        ? 'Chat is closed in Play mode.'
        : 'No browser has an encrypted connection right now.',
  );
  syncList(get('browser-list'), browsers, (b) => b.id, ({ safetyCode, openedAt }) => {
    const item = create('li');
    item.append(create('b', '', grouped(safetyCode)), create('span', 'soft', `since ${clock(openedAt)}`));
    return item;
  });

  show('activity-empty', activity.length === 0);
  show('clear-activity', activity.length > 0);
  syncList(get('activity-list'), activity, (entry) => String(entry.id), ({ at, text }) => {
    const item = create('li');
    const time = create('time', 'soft', clock(at));
    time.dateTime = at;
    item.append(time, create('span', '', text));
    return item;
  });
}

// ---- Questions, above every page -----------------------------------------------------------------------------------

const APPROVE: Record<ApprovalView['kind'], string> = { session: 'Accept', program: 'Allow', agent: 'Approve' };
const REJECT: Record<ApprovalView['kind'], string> = { session: 'Refuse', program: 'Do not allow', agent: 'Reject' };

function renderQuestions({ approvals }: WindowState): void {
  syncList(get('approvals'), approvals, (a) => a.id, (approval) => {
    // Somebody who scrolled down would not see the question.
    get('content').scrollTop = 0;
    return makeQuestion(approval);
  });
}

function makeQuestion({ id, kind, title, message, detail, expiresAt }: ApprovalView): HTMLElement {
  const card = create('section', 'question');
  const top = create('div', 'head');
  const time = create('span', 'soft time-left');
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

  const answer = (cmd: 'approve' | 'reject') => {
    for (const one of both) one.disabled = true;
    // When it worked the question disappears. Otherwise it can be answered again.
    void command({ cmd, id }).then((worked) => {
      if (!worked) for (const one of both) one.disabled = false;
    });
  };
  const both = [button(APPROVE[kind], 'btn', () => answer('approve')), button(REJECT[kind], 'btn btn-quiet', () => answer('reject'))];
  for (const one of both) one.disabled = true;
  setTimeout(() => both.forEach((one) => (one.disabled = false)), SAFE_CLICK_MS);
  const buttons = create('div', 'buttons');
  buttons.append(...both);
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

// ---- Start -----------------------------------------------------------------------------------------------------------

onClickOnce('new-code', () => command({ cmd: 'new_code' }));
onClickOnce('end-session', () => command({ cmd: 'end_session' }));
onClickOnce('pause', () => command({ cmd: 'pause' }));
onClickOnce('resume', () => command({ cmd: 'resume' }));
onClickOnce('download-model', () => command({ cmd: 'download_model' }));
onClick('mode-streaming', () => state?.mode !== 'streaming' && command({ cmd: 'mode', mode: 'streaming' }));
onClick('mode-ai', () => state?.mode !== 'ai' && command({ cmd: 'mode', mode: 'ai' }));
onClick('get-ollama', () => shell({ action: 'get_ollama' }));
onClick('open-website', () => shell({ action: 'open_website' }));
onClick('clear-activity', () =>
  confirmThen({ title: 'Clear this list?', text: 'It is deleted from this PC. Your chats and games stay.', yes: 'Clear' }, () => host.command({ cmd: 'clear_activity' })),
);
acceptDrops(() => state?.view === 'main');

host.onState(render);
host.ready();
setInterval(renderTimes, 1000);
