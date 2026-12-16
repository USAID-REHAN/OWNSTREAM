/** The colour schemes of both apps. Every scheme has a colour for AI mode and one for playing. */
export const THEMES = {
  ice: { name: 'Ice and ember', ai: '#4d8dff', play: '#ff5a2e', base: '#07090f' },
  emerald: { name: 'Emerald and gold', ai: '#1fd6a0', play: '#ffab2e', base: '#060b0b' },
  violet: { name: 'Violet and rose', ai: '#8b6cff', play: '#ff3f7f', base: '#0a0811' },
} as const;

export type ThemeName = keyof typeof THEMES;
export const THEME_NAMES = Object.keys(THEMES) as ThemeName[];
export const DEFAULT_THEME: ThemeName = 'ice';

/** full: the 3D scene moves. still: it is drawn once and again when something changes. off: no 3D. */
export const EFFECTS = ['full', 'still', 'off'] as const;
export type Effects = (typeof EFFECTS)[number];

export type PcMode = 'ai' | 'streaming';

/** Puts the colours of a scheme on the page. The stylesheet (look.css) uses them for everything. */
export function paintTheme(root: HTMLElement, theme: ThemeName, mode: PcMode): void {
  const { ai, play, base } = THEMES[theme];
  root.dataset.theme = theme;
  root.style.setProperty('--ai', ai);
  root.style.setProperty('--play', play);
  root.style.setProperty('--base', base);
  root.style.setProperty('--acc', mode === 'ai' ? ai : play);
}
