import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { codeFileName, fileContent, fileName } from './content';
import { makeFile } from './save';
import { pdfText } from './to-pdf';
import { fileNote, wantedFiles } from './wanted';

const ANSWER = `# Study plan: week 1

Learn **keys** and *joins* with \`SELECT\`, see [the guide](https://example.com/guide) or [this](javascript:alert(1)).

- Monday
  - Read chapter 1
- Tuesday

1. First
2. Second

| Day | Topic |
|---|---|
| Mon | A <b>key</b> |

\`\`\`sql
SELECT *
  FROM a < b;
\`\`\`

> A tip

![cat](https://evil.example/?q=secret)`;
const read = (file: File) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error!);
    reader.readAsArrayBuffer(file);
  });
const text = async (file: File) => new TextDecoder().decode(await read(file));

describe('wantedFiles', () => {
  it.each([
    ['Make me a PDF about photosynthesis', ['pdf']],
    ['Write a study plan and give it to me as a word file', ['docx']],
    ['can you create a docx of my notes?', ['docx']],
    ['Explain recursion in a PDF', ['pdf']],
    ['Save this as .txt please', ['txt']],
    ['generate an html page for my shop', ['html']],
    ['build me a web page about cats', ['html']],
    ['I need this in Word and PDF', ['docx', 'pdf']],
    ['convert that to pdf', ['pdf']],
    ['is ki pdf bana do', ['pdf']],
    ['iski word file bana do', ['docx']],
    ['give me this as a pdf', ['pdf']],
    ['convert this to html', ['html']],
    ['Make a PDF about the function of the heart for class 9', ['pdf']],
    ['Give me a pdf of C++ code for bubble sort', ['pdf']],
    ['Write a word file about our app for my teacher', ['docx']],
    ['Make a PDF on how to stay healthy', ['pdf']],
    ['mujhe iski pdf bana do', ['pdf']],
  ])('%s', (question, kinds) => expect(wantedFiles(question)).toEqual(kinds));

  it.each([
    'What is a PDF?',
    'I want to learn html',
    'Give me 10 MCQs on html',
    'Do you know html?',
    'Give me html code for a table',
    'My pdf is not opening, what should I do?',
    'Can you explain how to convert word to pdf?',
    'How do I make a PDF in Windows?',
    'Write a Python script that creates a PDF',
    'Write a summary of this pdf: keys are unique',
    'Write a sentence in words of one syllable',
    'Explain html tags',
    'Give me three words that rhyme with cat',
    'Explain recursion with one small example',
  ])('sees no wish for a file in: %s', (question) => {
    expect(wantedFiles(question)).toEqual([]);
    expect(fileNote(question)).toBeNull();
  });

  it('asks for a web page only when nothing else was wanted', () => {
    expect(fileNote('make an html page about cats')).toContain('```html');
    expect(fileNote('make a pdf and an html file about cats')).toContain('Markdown');
  });
});

describe('fileContent', () => {
  it('takes the content out of its wrapping and leaves the small talk out', () => {
    const inner = '# Leave letter\n\nDear teacher, I was ill on Monday and could not come to the class.';
    for (const answer of [inner, `Sure! Here is your document:\n\n${inner}\n\nLet me know if you need changes.`, `${inner}\n\nWould you like to change anything?`, `${inner}\n\n---\n\nFile: leave_letter.pdf`, `Here it is:\n\n\`\`\`markdown\n${inner}\n\`\`\``]) {
      const { name, blocks, page } = fileContent(answer, 'Chat on 28 Dec');
      expect(name).toBe('Leave letter');
      expect(blocks.map((block) => block.kind)).toEqual(['heading', 'paragraph']);
      expect(page).toBeNull();
    }
  });

  it('keeps real program code in a document', () => {
    const { blocks } = fileContent('A loop:\n\n```python\nfor i in range(3): print(i)\n```\n\nIt prints three numbers.', 'x');
    expect(blocks.map((block) => block.kind)).toEqual(['paragraph', 'code', 'paragraph']);
  });

  it('leaves out a second copy of the document', () => {
    const { blocks } = fileContent('# Keys\n\nA key is unique.\n\n```\n# Keys\n\nA key is unique.\n```\n\n```python\n# Print it\nprint(1)\n```', 'x');
    expect(blocks.map((block) => block.kind)).toEqual(['heading', 'paragraph', 'code']);
  });

  it('leaves the name of the file out of the document', () => {
    // The line below makes a heading out of the last one in Markdown.
    const { name, blocks } = fileContent('# **Study plan**.docx\n\nRead chapter 1.\n\n---\n\nFile: study_plan.pdf\n---', 'x');
    expect(name).toBe('Study plan');
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, runs: [{ text: 'Study plan', bold: true }, { text: '' }] },
      { kind: 'paragraph', runs: [{ text: 'Read chapter 1.' }] },
    ]);
  });

  it('uses a web page of the model as it is', async () => {
    const html = '<!DOCTYPE html>\n<html><head><title>My shop</title></head><body><h1>Hi</h1></body></html>';
    for (const answer of [html, `Here is the page:\n\n\`\`\`html\n${html}\n\`\`\`\n\nEnjoy!`]) {
      const content = fileContent(answer, 'x');
      expect(content).toMatchObject({ name: 'My shop', page: html });
      expect(await text(await makeFile('html', content))).toBe(html);
    }
  });

  it('gives names that Windows accepts', () => {
    expect(fileName('Week 1: keys / joins?')).toBe('Week 1 keys joins');
    expect(fileName('Study plan.docx')).toBe('Study plan');
    expect(fileName('  ...  ')).toBe('Ownstream answer');
    expect(fileName('CON')).toBe('CON file');
    expect(fileName('nul.txt')).toBe('nul file');
    expect(fileName('nul.backup')).toBe('nul backup file');
    expect(fileName('invoice\u202excod.exe')).toBe('invoice xcod.exe');
    expect(fileName('مطالعہ')).toBe('مطالعہ');
    expect([...fileName('a'.repeat(200))]).toHaveLength(60);
    expect(codeFileName('python')).toBe('code.py');
    expect(codeFileName('whatever')).toBe('code.txt');
  });
});

describe('makeFile', () => {
  const content = fileContent(ANSWER, 'x');

  it('writes plain text without the signs of Markdown', async () => {
    const file = await makeFile('txt', content);
    expect(file.name).toBe('Study plan week 1.txt');
    const saved = await text(file);
    expect(saved).toContain('Study plan: week 1\r\n==================\r\n');
    expect(saved).toContain('- Monday\r\n  - Read chapter 1\r\n- Tuesday');
    expect(saved).toContain('1. First\r\n2. Second');
    expect(saved).toContain('SELECT *\r\n  FROM a < b;');
    expect(saved).not.toMatch(/\*\*|evil\.example/);
  });

  it('writes a web page that runs nothing and loads nothing', async () => {
    const page = await text(await makeFile('html', content));
    const { body } = new DOMParser().parseFromString(page, 'text/html');
    expect(body.querySelector('h1')?.textContent).toBe('Study plan: week 1');
    expect(body.querySelector('td:last-child')?.textContent).toBe('A <b>key</b>');
    expect([...body.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['https://example.com/guide']);
    expect(body.querySelector('img, script')).toBeNull();
    expect(page).not.toContain('evil.example');
  });

  it('writes a Word file with real headings, lists and tables', async () => {
    const parts = unzipSync(await read(await makeFile('docx', content)));
    const document = strFromU8(parts['word/document.xml']);
    expect(document).toContain('w:val="Heading1"');
    expect(document.match(/<w:numPr>/g)).toHaveLength(5);
    expect(document).toContain('<w:tbl>');
    expect(document).toContain('  FROM a &lt; b;');
    expect(Object.values(parts).map((part) => strFromU8(part)).join()).not.toMatch(/evil\.example|javascript:/);
  });

  it('writes Urdu from right to left in Word, and says so when a PDF cannot show it', async () => {
    const urdu = fileContent('# مطالعہ\n\nپیر کو پہلا باب پڑھیں۔', 'x');
    expect(strFromU8(unzipSync(await read(await makeFile('docx', urdu)))['word/document.xml'])).toContain('<w:bidi/>');
    await expect(makeFile('pdf', urdu)).rejects.toThrow('Download it as Word');
  });

  it('writes a PDF, also with emoji and arrows', async () => {
    expect(pdfText('Done ✅ → next 🎉 café ≤ 5')).toBe('Done [x] -> next  café ≤ 5');
    const file = await makeFile('pdf', fileContent('# Plan 🎉\n\nA → B', 'x'));
    expect(file.name).toBe('Plan 🎉.pdf');
    expect((await text(file)).slice(0, 5)).toBe('%PDF-');
  });
});
