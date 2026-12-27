import { memo, useMemo, useState } from 'react';
import { errorText } from '@/lib/format';
import { Button } from '@/ui/controls';
import { toast } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { fileContent } from './files/content';
import { copyAnswer, makeFile, save } from './files/save';
import { FILE_KINDS, FILE_LABELS, FileKind, wantedFiles } from './files/wanted';

export function CopyButton({ copy, label, className }: { copy: () => Promise<void>; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const onClick = () =>
    copy().then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2_000);
      },
      () => toast('This browser did not allow copying. Select the text and press Ctrl + C.', 'bad'),
    );
  return (
    <Button small look="quiet" icon={copied ? 'check' : 'copy'} aria-label={copied ? 'Copied' : label} onClick={() => void onClick()} className={className}>
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </Button>
  );
}

/** Copy and download under an answer. When the question asked for a file, the file itself stands there, ready to save. */
export const AnswerActions = memo(function AnswerActions({ answer, question, title }: { answer: string; question: string | null; title: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<FileKind | null>(null);
  const wanted = useMemo(() => wantedFiles(question ?? ''), [question]);
  // The chat has a date as its name until somebody changes it, which says nothing about one answer.
  const content = useMemo(() => fileContent(answer, title), [answer, title]);

  const download = async (kind: FileKind) => {
    setBusy(kind);
    try {
      save(await makeFile(kind, content));
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {wanted.length > 0 && (
        <ul aria-label="Files" className="mt-3 flex max-w-[75ch] flex-wrap gap-2">
          {wanted.map((kind) => (
            <li key={kind} className="flex w-full max-w-md items-center gap-3 rounded-2xl bg-white/7 py-2.5 pr-2.5 pl-4 shadow-[inset_0_0_0_1px_#ffffff1f]">
              <Icon name="file" size={26} className="shrink-0 text-acc" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={`${content.name}.${kind}`}>
                  {content.name}.{kind}
                </p>
                <p className="text-sm text-muted">{FILE_LABELS[kind]} file, made in this browser</p>
              </div>
              <Button small look="primary" icon="download" busy={busy === kind} aria-label={`Download ${content.name}.${kind}`} onClick={() => void download(kind)}>
                Download
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1.5 -ml-2 flex flex-wrap items-center gap-x-1 gap-y-1">
        <CopyButton label="Copy answer" copy={() => copyAnswer(answer)} />
        <Button small look="quiet" icon="download" aria-expanded={open} onClick={() => setOpen(!open)}>
          Download as
        </Button>
        {open &&
          FILE_KINDS.map((kind) => (
            <Button key={kind} small busy={busy === kind} aria-label={`Download as ${FILE_LABELS[kind]}`} onClick={() => void download(kind)}>
              {FILE_LABELS[kind]}
            </Button>
          ))}
      </div>
    </>
  );
});
