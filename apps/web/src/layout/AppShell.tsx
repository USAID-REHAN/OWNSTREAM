import { Suspense, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { serverWaking } from '@/api/client';
import { useMe } from '@/api/hooks';
import { cx } from '@/lib/format';
import { useStore } from '@/lib/store';
import { navItems } from '@/routes';
import { IconButton } from '@/ui/controls';
import { Loading, Notice } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { LinkLine } from './LinkLine';
import { Logo } from './Logo';

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const waking = useStore(serverWaking);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#content" className="sr-only z-50 rounded-lg bg-teal px-4 py-2 text-teal-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to the page
      </a>
      <aside className="border-line bg-rail max-lg:border-b lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r">
        <div className="flex items-center justify-between px-5 py-4">
          <Logo />
          <IconButton icon={menuOpen ? 'close' : 'menu'} label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)} className="lg:hidden" />
        </div>
        <nav aria-label="Pages" className={cx('px-3 pb-4 lg:block lg:flex-1 lg:overflow-y-auto', !menuOpen && 'max-lg:hidden')}>
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    cx('flex items-center gap-3 rounded-lg px-3 py-2 font-medium transition-colors', isActive ? 'bg-teal/12 text-teal' : 'text-muted hover:bg-field hover:text-text')
                  }
                >
                  <Icon name={item.icon} />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <SignedInAs hidden={!menuOpen} />
      </aside>
      <div className="flex min-w-0 flex-col">
        <LinkLine />
        {waking && (
          <div className="px-4 pt-4 sm:px-8">
            <Notice>The server was asleep and is starting. This can take up to a minute.</Notice>
          </div>
        )}
        <main id="content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          <Suspense fallback={<div className="p-8"><Loading /></div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function SignedInAs({ hidden }: { hidden: boolean }) {
  const { data: me } = useMe();
  const initials = (me?.displayName ?? '').split(/\s+/).map((word) => word[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className={cx('flex items-center gap-3 border-t border-line px-5 py-4', hidden && 'max-lg:hidden')}>
      {me?.avatarUrl ? (
        <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" className="size-9 rounded-full object-cover" />
      ) : (
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-field text-sm font-semibold text-teal">
          {initials}
        </span>
      )}
      <div className="min-w-0 text-sm">
        <div className="text-muted">Signed in as</div>
        <div className="truncate font-medium">{me?.displayName ?? '...'}</div>
      </div>
    </div>
  );
}
