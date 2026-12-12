import { useEffect } from 'react';
import { api } from '@/api/client';
import { useMe, useSave } from '@/api/hooks';
import type { TelegramLinkCode } from '@/api/types';
import { formatTime } from '@/lib/format';
import { Button, buttonClass } from '@/ui/controls';
import { ErrorNotice, Pill, toast, toastError } from '@/ui/feedback';
import { Panel } from '@/ui/layout';

const CHECK_EVERY_MS = 3_000;

export function TelegramPanel() {
  const { data: me, refetch } = useMe();
  const getCode = useSave(() => api<TelegramLinkCode>('/telegram/link-code', { method: 'POST' }));
  const unlink = useSave(() => api<void>('/telegram/link', { method: 'DELETE' }), 'me');
  const linked = me?.telegramLinked ?? false;
  const code = getCode.data;

  // The link is made in Telegram, so the page asks the server until it is there.
  useEffect(() => {
    if (!code || linked) return;
    const timer = setInterval(() => void refetch(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [code, linked, refetch]);

  return (
    <Panel title="Telegram" action={me && (linked ? <Pill tone="good">Linked</Pill> : <Pill tone="warn">Not linked</Pill>)}>
      {linked ? (
        <div className="space-y-4">
          <p className="text-muted">Alerts go to your Telegram chat. Send /status to the bot to check on your PC, or /stop to end a session.</p>
          <Button small look="danger" busy={unlink.isPending} onClick={() => unlink.mutate(undefined, { onSuccess: () => toast('Telegram was unlinked'), onError: toastError })}>
            Unlink Telegram
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-muted">Alerts are sent by the Ownstream bot. Link your chat once to receive them.</p>
          <ErrorNotice error={getCode.error} />
          {code ? (
            <div className="space-y-3 rounded-xl border border-line bg-ground p-4">
              <p>
                Send this to the bot before {formatTime(code.expiresAt)}:{' '}
                <code className="rounded bg-field px-2 py-1 font-mono text-teal">/start {code.code}</code>
              </p>
              <div className="flex flex-wrap gap-2">
                {code.link && (
                  <a href={code.link} target="_blank" rel="noreferrer" className={buttonClass('primary', true)}>
                    Open the bot in Telegram
                  </a>
                )}
                <Button small busy={getCode.isPending} onClick={() => getCode.mutate()}>
                  Get a new code
                </Button>
              </div>
            </div>
          ) : (
            <Button look="primary" busy={getCode.isPending} onClick={() => getCode.mutate()}>
              Link Telegram
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}
