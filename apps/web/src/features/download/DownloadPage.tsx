import { Link } from 'react-router';
import hostIcon from '../../../../host/assets/icon.png';
import { Logo } from '@/layout/Logo';
import { cx } from '@/lib/format';
import { HOST_DOWNLOAD_URL } from '@/lib/links';
import { useRoomView } from '@/room/room-state';
import { buttonClass } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { GUTTER, useTitle } from '@/ui/layout';

export function DownloadPage() {
  useTitle('Download Ownstream Host');
  useRoomView('page');

  return (
    <div className={cx(GUTTER, 'mx-auto w-full max-w-[78rem] space-y-4 py-4 sm:py-6')}>
      <section className="pane grid overflow-hidden md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="space-y-4 p-5 sm:space-y-5 sm:p-8 lg:p-10">
          <Logo />
          <div className="space-y-3">
            <h1 className="text-[clamp(1.9rem,9.6vw,2.4rem)] leading-[0.98] sm:text-[clamp(2.4rem,5vw,4.5rem)]">Ownstream Host</h1>
            <p className="max-w-[42ch] text-pretty text-muted sm:text-lg">
              Run AI on your own PC and stream your games to any browser. Install Host on the Windows PC that does the work.
            </p>
          </div>
          <div className="space-y-2">
            <a href={HOST_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={cx(buttonClass('primary'), 'w-full sm:w-auto')}>
              <Icon name="download" size={18} />
              Get Windows installer
            </a>
            <p className="text-sm text-muted">Windows 10 or 11. Choose the setup .exe under Assets on GitHub.</p>
          </div>
        </div>
        <div className="relative order-first grid min-h-28 place-items-center overflow-hidden border-b border-line bg-[radial-gradient(ellipse_at_center,color-mix(in_srgb,var(--acc)_24%,transparent),transparent_72%)] p-4 md:order-last md:border-b-0 md:border-l md:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(#ffffff0c_1px,transparent_1px),linear-gradient(90deg,#ffffff0c_1px,transparent_1px)] bg-size-[28px_28px] mask-[radial-gradient(ellipse_at_center,black,transparent_74%)]" />
          <img
            src={hostIcon}
            alt="Ownstream Host app icon"
            width={256}
            height={256}
            className="relative size-20 object-contain drop-shadow-[0_16px_28px_#000a] md:size-44 lg:size-52"
          />
        </div>
      </section>
      <section className="pane space-y-3 p-5 sm:p-6" aria-labelledby="host-setup">
        <h2 id="host-setup" className="text-lg">Set up your PC</h2>
        <ol className="grid list-decimal gap-3 pl-5 marker:font-semibold marker:text-acc md:grid-cols-3 md:gap-7 [&>li]:pl-1">
          <li>
            <h3>Install Host</h3>
            <p className="text-sm text-muted">Run the Windows setup on your gaming PC.</p>
          </li>
          <li>
            <h3>Open the app</h3>
            <p className="text-sm text-muted">Host shows a six-digit pairing code.</p>
          </li>
          <li>
            <h3>Pair your PC</h3>
            <p className="text-sm text-muted">
              Enter the code on the <Link to="/devices" className="text-text underline underline-offset-4">Devices page</Link>.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
