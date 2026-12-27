export type FileKind = 'docx' | 'pdf' | 'txt' | 'html';

export const FILE_LABELS: Record<FileKind, string> = { docx: 'Word', pdf: 'PDF', txt: 'Text', html: 'HTML' };
export const FILE_KINDS = Object.keys(FILE_LABELS) as FileKind[];

const NAMES: Record<FileKind, string> = {
  docx: String.raw`\.?docx?|(?:ms |microsoft )?word (?:file|document|doc|format)|(?:ms|microsoft) word`,
  pdf: String.raw`\.?pdfs?`,
  txt: String.raw`\.?txt|text (?:file|document)|notepad(?: file)?`,
  html: String.raw`\.html?|html (?:file|page|document|format)|web ?page`,
};
const ANY = `${Object.values(NAMES).join('|')}|html|word`;
const MAKING = 'make|create|generate|write|convert|turn|export|save|produce|build|design|prepare|read|open|edit|merge|split';
const ARTICLE = String.raw`(?:(?:an?|the|one|my|this|that|it|me|us)\s+){0,2}`;
/** A question about files, and not for one. "is ki pdf bana do" is Urdu for "make a PDF of this". */
const ABOUT = /^\s*(?:how|what|what's|why|when|where|which|who|is(?!\s+(?:ki|ka|ko|ke)\b)|are|does|did|do you know)\b/i;
const HOW = new RegExp(String.raw`\bhow (?:to|do i|can i|i can|we can)\b.{0,30}\b(?:${MAKING})\b.{0,30}(?<!\w)(?:${ANY})(?!\w)`, 'i');
const TROUBLE = /\b(?:not (?:opening|working|loading)|(?:won't|wont|doesn't|doesnt|can't|cant|cannot|does not|will not) (?:open|work|load|read))\b/i;
/** "a script that creates a PDF": here the program is wanted. */
const CODE = new RegExp(String.raw`\b(?:code|script|program|function|library|command|app)\s+(?:that|to|which|for)\s+(?:\w+\s+){0,2}?(?:${MAKING}|making|creating|generating|converting|reading)\w*\b.{0,40}(?<!\w)(?:${ANY})(?!\w)`, 'i');
/** "a summary of this pdf": the file is what the text is about. */
const SOURCE = new RegExp(String.raw`\b(?:of|from|about|between|on)\s+(?:(?:this|that|my|the|an?)\s+)?(?:${ANY})(?!\w)`, 'gi');
const MAKE = /\b(?:make|create|generate|write|give|send|export|save|convert|turn|download|produce|prepare|draft|build|put|deliver|provide|need|want|design|bana|banao|banado|bnado|bnao|(?:kar|kr|de|likh|bna) ?do|dedo|chahiye)\b/i;
const INTO = new RegExp(String.raw`\b(?:in|as|into|to)\s+(?:(?:an?|the|one)\s+)?(?:${ANY})(?!\w)`, 'i');
const IN_WORD = /\b(?:in|as|into|to)\s+word\b(?!\s+(?:order|form|count|by))/i;
/** "html" alone is mostly the language: "I want to learn html". */
const BARE_HTML = new RegExp(String.raw`\b(?:(?:as|into|to)\s+(?:an?\s+)?|(?:make|create|build|generate|bana|and)\s+${ARTICLE})html\b(?!\s+(?:code|tags?|tables?|elements?|attributes?|questions?|mcqs?|notes))`, 'i');
const LEARN = /\b(?:learn|study|understand)\b[^.]{0,20}\bhtml\b/i;

/** The kinds of files that a question asks for, in the order of the list above. Empty for most questions. */
export function wantedFiles(question: string): FileKind[] {
  const text = question.replace(SOURCE, ' ');
  if (ABOUT.test(text) || HOW.test(text) || TROUBLE.test(text) || CODE.test(text) || !(MAKE.test(text) || INTO.test(text))) return [];
  return FILE_KINDS.filter(
    (kind) =>
      new RegExp(String.raw`(?<!\w)(?:${NAMES[kind]})(?!\w)`, 'i').test(text) ||
      (kind === 'docx' && IN_WORD.test(text)) ||
      (kind === 'html' && BARE_HTML.test(text) && !LEARN.test(text)),
  );
}

const DOCUMENT_NOTE = `The website turns your answer to the next message into a file for the user. So write the content of that file itself, complete and ready to use, in Markdown. Start with a title after "# ". Write every part in full sentences and not only a list of what it would cover. Do not greet, do not ask a question at the end, do not write about the file, do not write program code that creates a file, and never say that you cannot make files. Write formulas as plain text and not in LaTeX. Never invent facts about the user: put [square brackets] where the user has to fill something in. When the user means something from earlier in this chat, write it out again in full.`;
const PAGE_NOTE = `The website turns your answer to the next message into an HTML file for the user. So answer with one complete web page in a single \`\`\`html code block, with a <title>, and with its CSS in a <style> element. Write nothing before or after the code block, and never say that you cannot make files. When the user means something from earlier in this chat, use that content in full.`;

/** What the model has to know to answer a question that asks for a file. Null for all other questions. */
export function fileNote(question: string): string | null {
  const kinds = wantedFiles(question);
  if (kinds.length === 0) return null;
  return kinds.length === 1 && kinds[0] === 'html' ? PAGE_NOTE : DOCUMENT_NOTE;
}
