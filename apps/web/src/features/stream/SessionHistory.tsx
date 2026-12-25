import { useState } from 'react';
import { Link } from 'react-router';
import { useDevices, useResource, useSessions } from '@/api/hooks';
import type { StreamSession } from '@/api/types';
import { formatDateTime, formatLength } from '@/lib/format';
import { isOpen, SESSION_STATUS } from '@/sessions/text';
import { Button, buttonClass, TextField } from '@/ui/controls';
import { Dialog, Empty, ErrorNotice, Loading, Pill, toast, toastError } from '@/ui/feedback';
import { Panel } from '@/ui/layout';

const HEADINGS = ['Game', 'PC', 'Started', 'Length', 'FPS', 'Delay', 'Status', 'Note'];

export function SessionHistory() {
  const { data: sessions, error, isPending, refetch } = useSessions();
  const { data: devices } = useDevices();
  const { remove } = useResource<StreamSession, object>('sessions');
  const [noteFor, setNoteFor] = useState<StreamSession | null>(null);

  return (
    <Panel title="Session history">
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading />}
      {sessions?.length === 0 && <Empty title="No sessions yet">Play a game from your library, and it will be listed here with its length and quality.</Empty>}
      {sessions && sessions.length > 0 && (
        <div className="relative max-h-[calc(100dvh-15rem)] overflow-auto">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead className="text-sm text-muted">
              <tr>
                {HEADINGS.map((heading) => (
                  <th key={heading} className="pr-4 pb-2 font-medium whitespace-nowrap">
                    {heading}
                  </th>
                ))}
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id} className="border-t border-line align-top [&>td]:py-2 [&>td]:pr-3">
                  <td className="font-medium">{session.gameTitle ?? 'Desktop'}</td>
                  <td>{devices?.find((d) => d.id === session.hostDeviceId)?.name ?? ''}</td>
                  <td className="whitespace-nowrap">{formatDateTime(session.startedAt ?? session.createdAt)}</td>
                  <td className="whitespace-nowrap">{session.lengthSeconds === null ? '' : formatLength(session.lengthSeconds)}</td>
                  <td className="tabular-nums">{session.avgFps ?? ''}</td>
                  <td className="whitespace-nowrap tabular-nums">{session.avgLatencyMs === null ? '' : `${session.avgLatencyMs} ms`}</td>
                  <td>
                    <Pill tone={SESSION_STATUS[session.status].tone}>{SESSION_STATUS[session.status].label}</Pill>
                  </td>
                  <td className="max-w-56 text-sm text-muted">{session.note}</td>
                  <td className="pr-0!">
                    {isOpen(session.status) ? (
                      <Link to={`/stream/${session.id}`} className={buttonClass('primary', true)}>
                        Open
                      </Link>
                    ) : (
                      <div className="flex justify-end">
                        <Button small look="quiet" onClick={() => setNoteFor(session)}>
                          {session.note ? 'Edit note' : 'Add note'}
                        </Button>
                        <Button
                          small
                          look="quiet"
                          busy={remove.isPending && remove.variables === session.id}
                          onClick={() => remove.mutate(session.id, { onSuccess: () => toast('Session deleted'), onError: toastError })}
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {noteFor && <NoteDialog session={noteFor} onClose={() => setNoteFor(null)} />}
    </Panel>
  );
}

function NoteDialog({ session, onClose }: { session: StreamSession; onClose(): void }) {
  const { update } = useResource<StreamSession, { note: string | null }>('sessions');
  const [note, setNote] = useState(session.note ?? '');
  return (
    <Dialog title={`Note for ${session.gameTitle ?? 'this session'}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate({ id: session.id, note: note.trim() || null }, { onSuccess: onClose });
        }}
      >
        <TextField label="Note" autoFocus maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Smooth on hotel Wi-Fi at 720p" />
        <ErrorNotice error={update.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={update.isPending}>
            Save note
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
