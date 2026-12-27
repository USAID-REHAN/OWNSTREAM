import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { serverWaking } from '@/api/client';
import { useMe } from '@/api/hooks';
import { useSignedIn } from '@/auth/AuthProvider';
import { cx } from '@/lib/format';
import { useStore } from '@/lib/store';
import { useCurrentPc } from '@/realtime/host-selection';
import { useAgentNotifications } from '@/realtime/notifications';
import { changeRoom } from '@/room/room-state';
import { navItems } from '@/routes';
import { IconButton } from '@/ui/controls';
import { Loading, Notice } from '@/ui/feedback';
import { GUTTER } from '@/ui/layout';
import { Logo } from './Logo';
import { PcStatus } from './PcStatus';

export function AppShell() {
  const waking = useStore(serverWaking);
  // Only decides what the menu shows. The login keeps the role it had when the user signed in.
  const isAdmin = useSignedIn()?.user.app_metadata?.role === 'admin';
  const { pathname } = useLocation();
  const [openOn, setOpenOn] = useState<string | null>(null);
  // The menu of a phone closes by itself when another page opens.
  const menuOpen = openOn === pathname;
  // A chat fills the window and scrolls inside, so its question field is always in view.
  const fitsWindow = pathname.startsWith('/chat');
  useRoomFollowsPc();
  useAgentNotifications();
  useEffect(() => {
    // Not returned: new browsers give a promise here, and React would call it as the clean-up.
    void window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className={cx('flex min-h-dvh flex-col', fitsWindow && 'lg:h-dvh')}>
      <a href="#content" className="btn sr-only z-50 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to the page
      </a>
      <header className="site-header mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 px-4 py-3 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-3">
        <Link to="/" aria-label="Ownstream, home" className="lg:justify-self-start">
          <Logo />
        </Link>
        <IconButton icon={menuOpen ? 'close' : 'menu'} label={menuOpen ? 'Close menu' : 'Open menu'} aria-controls="site-pages" aria-expanded={menuOpen} onClick={() => setOpenOn(menuOpen ? null : pathname)} className="max-lg:order-2 lg:hidden" />
        <nav id="site-pages" aria-label="Pages" className={cx('menu max-lg:order-4 max-lg:w-full', !menuOpen && 'max-lg:hidden')}>
          <ul className="flex flex-wrap gap-0.5 max-lg:flex-col">
            {navItems.filter((item) => !item.adminOnly || isAdmin).map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    cx('flex min-h-10 items-center rounded-full px-3 text-[0.95rem] font-medium whitespace-nowrap transition-colors xl:px-3.5', isActive ? 'bg-white/10 text-white' : 'text-[#c0c7d5] hover:bg-white/5 hover:text-white')
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {/* On a phone the PC gets a line of its own under the logo. */}
        <div className="flex items-center justify-end gap-3 max-lg:contents">
          <div className="min-w-0 wrap-anywhere max-lg:order-3 max-lg:w-full">
            <PcStatus />
          </div>
          <Account />
        </div>
      </header>
      {waking && (
        <div className={GUTTER}>
          <Notice>The server is taking longer than usual to respond.</Notice>
        </div>
      )}
      <main id="content" tabIndex={-1} className={cx('flex min-w-0 flex-1 flex-col outline-none', fitsWindow && 'lg:min-h-[30rem]')}>
        <Suspense fallback={<div className={cx(GUTTER, 'pt-8')}><Loading /></div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

/** The scene has the colour of what the PC does now, and its processor shows the real load. */
function useRoomFollowsPc(): void {
  const { live } = useCurrentPc();
  const mode = live?.mode ?? 'ai';
  const load = live?.cpu ?? null;
  useEffect(() => changeRoom({ mode, processorLoad: load }), [mode, load]);
}

function Account() {
  const { data: me } = useMe();
  const initials = (me?.displayName ?? '').split(/\s+/).map((word) => word[0]).slice(0, 2).join('').toUpperCase();
  return (
    <Link to="/settings#account" title={me ? `Signed in as ${me.displayName}` : undefined} className="shrink-0 rounded-full max-lg:order-1 max-lg:ml-auto">
      <span className="sr-only">Signed in as {me?.displayName ?? '...'}</span>
      {me?.avatarUrl ? (
        <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" className="size-9 rounded-full object-cover ring-1 ring-white/25" />
      ) : (
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-white/12 text-sm font-semibold ring-1 ring-white/20">
          {initials}
        </span>
      )}
    </Link>
  );
}
