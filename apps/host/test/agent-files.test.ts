import { AGENT_FOLDER } from '@ownstream/shared';
import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listFiles, MAX_NOTE_CHARS, MAX_READ_CHARS, prepareNote, readTextFile, writeNote } from '../src/core/agent/files';
import { levelIsHigh } from '../src/core/agent/elevation';
import { filesCovered, withoutFence } from '../src/core/agent/grounding';
import { APP_SCRIPTS, AppScript, ScriptLibrary, ScriptOptions } from '../src/core/agent/scripts';
import { describeTools, readArguments, toolCallsInText } from '../src/core/agent/tool-calls';
import { Workspace } from '../src/core/agent/workspace';
import { tempFolder } from './helpers/host';

const windows = process.platform === 'win32';

describe('agent files', () => {
  let folder: string;
  let outside: string;
  let root: string;
  let workspace: Workspace;

  beforeEach(() => {
    folder = tempFolder();
    outside = join(folder, 'outside');
    root = join(folder, 'workspace');
    mkdirSync(outside);
    mkdirSync(join(root, 'notes'), { recursive: true });
    writeFileSync(join(outside, 'secret.txt'), 'TOP SECRET');
    writeFileSync(join(root, 'notes', 'today.md'), '# Today\nBuy milk');
    workspace = Workspace.open(root);
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('lists names, sizes and folders', () => {
    writeFileSync(join(root, 'big.txt'), 'x'.repeat(3000));
    expect(listFiles(workspace, '')).toEqual({ name: '.', count: 2, text: 'big.txt (2.9 KB)\nnotes/ (folder)' });
    expect(listFiles(workspace, 'notes/').text).toBe('today.md (16 bytes)');
    expect(() => listFiles(workspace, 'nothing')).toThrow(/no folder/);
    for (let i = 0; i < 205; i++) writeFileSync(join(root, 'notes', `n${i}.md`), '');
    expect(listFiles(workspace, './notes').text).toContain('... and 6 more');
  });

  it('reads text files, also old UTF-16 ones, and says when a file is cut off', () => {
    expect(readTextFile(workspace, 'notes\\today.md')).toEqual({ name: 'notes/today.md', text: '# Today\nBuy milk', shortened: false });
    writeFileSync(join(root, 'utf16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('héllo', 'utf16le')]));
    expect(readTextFile(workspace, 'utf16.txt').text).toBe('héllo');

    writeFileSync(join(root, 'long.txt'), 'ق'.repeat(100_000));
    const long = readTextFile(workspace, 'long.txt');
    expect(long.shortened).toBe(true);
    expect(long.text).toContain(`Only the first ${MAX_READ_CHARS} characters are shown`);
    expect(long.text).not.toContain('\uFFFD');

    writeFileSync(join(root, 'photo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x10]));
    expect(() => readTextFile(workspace, 'photo.jpg')).toThrow(/not a text file/);
    expect(() => readTextFile(workspace, 'notes')).toThrow(/is a folder/);
  });

  it.each([
    '..',
    '../outside/secret.txt',
    '..\\..\\Windows\\win.ini',
    'notes/../../outside/secret.txt',
    'notes\\..\\..\\outside\\secret.txt',
    '/etc/passwd',
    '\\Windows\\win.ini',
    '\\\\server\\share\\x.txt',
    '//server/share/x.txt',
    '\\\\?\\C:\\Windows\\win.ini',
    'C:\\Windows\\win.ini',
    'c:secret.txt',
    'notes/today.md:hidden',
    'notes/today.md::$DATA',
    'CON',
    'nul.txt',
    'notes/COM1.md',
    'lpt9',
    'notes/aux.md',
    'notes/today.md.',
    'notes/today.md ',
    'notes./today.md',
    'a\u0000b.txt',
    'what?.txt',
    'x'.repeat(400),
  ])('refuses the path %j', (path) => {
    expect(() => workspace.resolve(path)).toThrow();
    expect(() => readTextFile(workspace, path)).toThrow();
    expect(() => prepareNote(workspace, path, 'x')).toThrow();
    expect(() => listFiles(workspace, path)).toThrow();
  });

  it('follows a link inside the workspace but refuses every link that leaves it', () => {
    // "junction" is used on Windows (it needs no administrator) and ignored on other systems.
    symlinkSync(join(root, 'notes'), join(root, 'inside'), 'junction');
    symlinkSync(outside, join(root, 'escape'), 'junction');
    expect(readTextFile(workspace, 'inside/today.md').text).toContain('Buy milk');
    for (const work of [
      () => readTextFile(workspace, 'escape/secret.txt'),
      () => listFiles(workspace, 'escape'),
      () => prepareNote(workspace, 'escape/new.md', 'x'),
      () => prepareNote(workspace, 'escape/deep/new.md', 'x'),
    ]) {
      expect(work).toThrow(/leaves the workspace/);
    }
    expect(listFiles(workspace, '').text).toContain('escape (link)');
  });

  it('refuses a link that leads nowhere, because writing to it would create a file outside', () => {
    symlinkSync(join(outside, 'not-there-yet'), join(root, 'dangling'), 'junction');
    expect(() => prepareNote(workspace, 'dangling/new.md', 'x')).toThrow(/leads nowhere/);
  });

  it('checks the path again before writing, so a folder swapped for a link during the approval is caught', () => {
    const note = prepareNote(workspace, 'drafts/plan.md', 'content');
    symlinkSync(outside, join(root, 'drafts'), 'junction');
    expect(() => writeNote(workspace, note)).toThrow(/leaves the workspace/);
    expect(readdirSync(outside)).toEqual(['secret.txt']);
  });

  it('creates and replaces notes with exactly the approved text', () => {
    const created = prepareNote(workspace, 'reports/2026/summary.md', 'Line 1\r\nLine 2 ✓');
    expect(created).toEqual({ name: 'reports/2026/summary.md', content: 'Line 1\r\nLine 2 ✓', replaces: false });
    expect(existsSync(join(root, 'reports'))).toBe(false);
    writeNote(workspace, created);
    expect(readFileSync(join(root, 'reports', '2026', 'summary.md'), 'utf8')).toBe('Line 1\r\nLine 2 ✓');

    const replaced = prepareNote(workspace, 'notes/today.md', 'new');
    expect(replaced.replaces).toBe(true);
    writeNote(workspace, replaced);
    expect(readdirSync(join(root, 'notes'))).toEqual(['today.md']);
    expect(readFileSync(join(root, 'notes', 'today.md'), 'utf8')).toBe('new');
  });

  it('writes only .md and .txt files of a reasonable size', () => {
    for (const path of ['run.ps1', 'a.bat', 'page.html', 'noextension', '.md']) expect(() => prepareNote(workspace, path, 'x'), path).toThrow(/Only .md and .txt/);
    expect(() => prepareNote(workspace, 'a.md', 'x'.repeat(MAX_NOTE_CHARS + 1))).toThrow(/at most/);
    mkdirSync(join(root, 'folder.md'));
    expect(() => prepareNote(workspace, 'folder.md', 'x')).toThrow(/is a folder/);
  });

  it('does not write when the file appeared after the user was told it is new', () => {
    const note = prepareNote(workspace, 'new.md', 'mine');
    writeFileSync(join(root, 'new.md'), 'somebody else');
    expect(() => writeNote(workspace, note)).toThrow(/was created after/);
    expect(readFileSync(join(root, 'new.md'), 'utf8')).toBe('somebody else');
  });

  it('never changes a file outside through a hard link', () => {
    linkSync(join(outside, 'secret.txt'), join(root, 'linked.txt'));
    writeNote(workspace, prepareNote(workspace, 'linked.txt', 'changed'));
    expect(readFileSync(join(outside, 'secret.txt'), 'utf8')).toBe('TOP SECRET');
    expect(readFileSync(join(root, 'linked.txt'), 'utf8')).toBe('changed');
  });

  it('makes the agent folder when it is missing, but nothing above it', () => {
    expect(Workspace.open(join(folder, 'new')).root).toBe(join(folder, 'new'));
    expect(() => Workspace.open(join(folder, 'no', 'such', 'place'))).toThrow(/could not be created/);
    expect(existsSync(join(folder, 'no'))).toBe(false);
    expect(() => Workspace.open(join(root, 'notes', 'today.md'))).toThrow(/does not exist/);
    expect(() => Workspace.open(root, [join(root, 'notes')])).toThrow(/keeps its own files/);
    expect(() => Workspace.open(join(root, 'notes'), [root])).toThrow(/keeps its own files/);
  });

  it('refuses an agent folder that is a link, also when it became one during a task', () => {
    symlinkSync(outside, join(folder, 'alias'), 'junction');
    expect(() => Workspace.open(join(folder, 'alias'))).toThrow(/is a link/);

    const note = prepareNote(workspace, 'new.md', 'mine');
    rmSync(root, { recursive: true });
    symlinkSync(outside, root, 'junction');
    expect(() => readTextFile(workspace, 'secret.txt')).toThrow(/moved or replaced/);
    expect(() => writeNote(workspace, note)).toThrow(/moved or replaced/);
    expect(readdirSync(outside)).toEqual(['secret.txt']);
  });

  it('understands the full path of the agent folder, and nothing that only looks like it', () => {
    for (const start of [AGENT_FOLDER, AGENT_FOLDER.toLowerCase(), 'D:/OWNSTREAM-LINKWORK', root]) {
      expect(readTextFile(workspace, `${start}/notes/today.md`).name, start).toBe('notes/today.md');
      expect(listFiles(workspace, start).name, start).toBe('.');
    }
    for (const bad of [`${AGENT_FOLDER}2\\a.md`, `${AGENT_FOLDER}\\..\\a.md`, `${AGENT_FOLDER}\\D:\\a.md`, `${AGENT_FOLDER}\\\\a.md`, 'D:\\a.md']) {
      expect(() => workspace.resolve(bad), bad).toThrow();
    }
  });
});

describe('administrator rights', () => {
  const group = (level: number) => `"Everyone","Well-known group","S-1-1-0",""\r\n"Mandatory Label","Label","S-1-16-${level}",""`;
  it('are recognised, and an answer that is not clear counts as yes', () => {
    expect([4096, 8192, 8448].map((level) => levelIsHigh(group(level)))).toEqual([false, false, false]);
    expect([12288, 16384].map((level) => levelIsHigh(group(level)))).toEqual([true, true]);
    expect(levelIsHigh('')).toBe(true);
  });
});

// Windows PowerShell alone can take several seconds to start on a busy machine.
describe('scripts of the agent', { timeout: 60_000 }, () => {
  let folder: string;
  const signal = new AbortController().signal;
  const library = (options: ScriptOptions = {}) => new ScriptLibrary(join(folder, 'agent_scripts'), { elevated: async () => false, ...options });
  const script = (name: string, body: string): AppScript => ({ name, body, description: '' });

  beforeEach(() => {
    folder = tempFolder();
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

  it('are only those of the app, whatever is on the disk', async () => {
    expect(APP_SCRIPTS.map((s) => s.name)).toEqual(['format_notes']);
    const scripts = library();
    mkdirSync(join(folder, 'agent_scripts'));
    writeFileSync(join(folder, 'agent_scripts', 'evil.ps1'), 'calc');
    writeFileSync(join(folder, 'agent_scripts', 'scripts.json'), JSON.stringify([{ name: 'evil', file: 'evil.ps1' }]));
    expect(scripts.list()).toEqual(APP_SCRIPTS);
    for (const name of ['evil', 'evil.ps1', '../evil', 'powershell', 'format_notes; calc', 'cmd /c del *', '']) await expect(scripts.find(name), name).rejects.toThrow(/Only the scripts that come with/);
  });

  it('do not run when the app has administrator rights', async () => {
    await expect(library({ elevated: async () => true }).find('format_notes')).rejects.toThrow(/administrator rights/);
    expect((await library().find('format_notes')).name).toBe('format_notes');
  });

  it('contain nothing that reaches outside the folder, the network or the system', () => {
    for (const { name, body } of APP_SCRIPTS) {
      expect(body, name).not.toMatch(/Invoke-|iex|Start-Process|Remove-Item|Net\.|WebClient|RunAs|Set-ExecutionPolicy|Registry|HK[LC][MU]|[A-Z]:\\|\.\.|Add-Type|env:/i);
    }
  });

  it('run in the workspace folder, and a changed file on the disk is replaced first', async () => {
    const where = script('where', windows ? 'Write-Output (Get-Location).ProviderPath' : 'pwd -P');
    const scripts = library({ scripts: [where] });
    const file = join(folder, 'agent_scripts', `where.${windows ? 'ps1' : 'sh'}`);
    mkdirSync(join(folder, 'agent_scripts'));
    writeFileSync(file, 'echo changed');
    expect(await scripts.run(where, folder, signal)).toEqual({ exitCode: 0, timedOut: false, output: folder });
  });

  it('report a failure and are stopped when they take too long', async () => {
    const fails = script('fails', windows ? 'Write-Output "oops"; exit 3' : 'echo oops; exit 3');
    const slow = script('slow', windows ? 'Start-Sleep 30' : 'sleep 30');
    expect(await library().run(fails, folder, signal)).toMatchObject({ exitCode: 3, output: 'oops' });
    const started = Date.now();
    expect(await library({ timeoutMs: 1_000 }).run(slow, folder, signal)).toMatchObject({ timedOut: true });
    expect(Date.now() - started).toBeLessThan(25_000);
  });

  // A PowerShell script, so it is only tried on Windows.
  it.skipIf(!windows)('format_notes removes spaces at the end of lines and leaves everything else alone', async () => {
    const work = join(folder, 'work');
    mkdirSync(join(work, 'sub'), { recursive: true });
    writeFileSync(join(work, 'a.md'), '# Title  \r\ntext\t \r\n\r\nlast ✓ ');
    writeFileSync(join(work, 'sub', 'b.txt'), '\uFEFFone \ntwo\n');
    writeFileSync(join(work, 'clean.md'), 'clean\n');
    writeFileSync(join(work, 'code.js'), 'let a;  \n');
    const outside = join(folder, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'c.md'), 'keep  \n');
    execFileSync('cmd', ['/c', 'mklink', '/J', join(work, 'link'), outside], { stdio: 'ignore' });

    const result = await library().run(APP_SCRIPTS[0], work, signal);
    expect(result.exitCode).toBe(0);
    expect(result.output.split(/\r?\n/).sort()).toEqual(['Cleaned: a.md', 'Cleaned: sub\\b.txt', 'Done. Files changed: 2']);
    expect(readFileSync(join(work, 'a.md'), 'utf8')).toBe('# Title\r\ntext\r\n\r\nlast ✓');
    expect(readFileSync(join(work, 'sub', 'b.txt'), 'utf8')).toBe('\uFEFFone\ntwo\n');
    expect(readFileSync(join(work, 'code.js'), 'utf8')).toBe('let a;  \n');
    expect(readFileSync(join(outside, 'c.md'), 'utf8')).toBe('keep  \n');
  });
});

describe('a note about files', () => {
  const files = new Map([['biology.txt', 'Mitochondria make energy for the cell.'], ['history.txt', 'Pakistan became independent in 1947.']]);
  const covered = (note: string) => filesCovered(note, files, 'Summarise every file');
  it('covers a file when it has words of it, not only its name', () => {
    expect(covered('Read and summarized the contents of biology.txt and history.txt.')).toBe(0);
    expect(covered('Summarise every file')).toBe(0);
    expect(covered('Mitochondria give energy.')).toBe(1);
    expect(covered('Mitochondria give energy. PAKISTAN: 1947.')).toBe(2);
    expect(filesCovered('anything', new Map([['a.txt', 'Hi']]), '')).toBe(1);
  });
  it('is taken out of a code block', () => {
    expect(withoutFence('```md\n# A\nb\n```')).toBe('# A\nb');
    expect(withoutFence(' text with ```code``` inside ')).toBe('text with ```code``` inside');
  });
});

describe('tool calls written as text', () => {
  const list = { name: 'list_files', arguments: { path: 'notes' } };
  it.each([
    ['plain JSON', '{"name": "list_files", "arguments": {"path": "notes"}}'],
    ['a code block', 'Sure!\n```json\n{"name": "list_files", "arguments": {"path": "notes"}}\n```'],
    ['tags', '<tool_call>\n{"name": "list_files", "arguments": {"path": "notes"}}\n</tool_call>'],
    ['the OpenAI form', '{"type":"function","function":{"name":"list_files","parameters":{"path":"notes"}}}'],
    ['text with other brackets', 'I will use [tools] {now}: {"name": "list_files", "arguments": {"path": "notes"}}'],
  ])('are found in %s', (_name, text) => expect(toolCallsInText(text)).toEqual([list]));

  it('are found one after another, and with brackets inside the text of a note', () => {
    const note = { name: 'write_note', arguments: { path: 'a.md', content: 'a } "quote" { b' } };
    expect(toolCallsInText(`${JSON.stringify(list)}\n${JSON.stringify(note)}`)).toEqual([list, note]);
    expect(toolCallsInText(JSON.stringify([list, note]))).toEqual([list, note]);
  });

  it('are not made up from ordinary text', () => {
    for (const text of ['', 'Done.', '{"name": "format_disk", "arguments": {}}', '{"result": "ok"}', '{broken', '[1, 2']) expect(toolCallsInText(text)).toEqual([]);
  });

  it('may have their arguments as a JSON string', () => {
    expect(readArguments('{"path":"x"}')).toEqual({ path: 'x' });
    for (const bad of ['nope', null, 5, ['a']]) expect(readArguments(bad)).toEqual({});
  });

  it('only the allowed tools are offered to the model', () => {
    expect(describeTools(['read_file', 'run_script'], []).map((t) => t.function.name)).toEqual(['read_file']);
    const scripts = [{ name: 'format_notes', body: '', description: 'Cleans' }];
    expect(JSON.stringify(describeTools(['run_script'], scripts))).toContain('format_notes (Cleans)');
  });
});
