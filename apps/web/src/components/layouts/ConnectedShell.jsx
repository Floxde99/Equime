import { Menu, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';

import { BrandLockup } from '@/components/ui/brand-lockup.jsx';
import { SkipLink } from '@/components/ui/skip-link.jsx';
import { LogoutButton } from '@/features/auth/LogoutButton.jsx';
import { NotificationBell } from '@/features/engagement/components/NotificationBell.jsx';
import { cn } from '@/lib/utils.js';
import { useAuthStore } from '@/stores/authStore.js';

/**
 * Chrome Stitch partagé : sidebar claire 288px + header sticky Equime.
 *
 * @param {{
 *   eyebrow: string,
 *   items: Array<{ to: string, label: string, icon: import('react').ComponentType<{ className?: string }>, end?: boolean }>,
 *   cta: { to: string, label: string },
 *   notificationsTo: string,
 *   navLabel: string,
 * }} props
 */
export function ConnectedShell({ eyebrow, items, cta, notificationsTo, navLabel }) {
  const user = useAuthStore((s) => s.user);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const drawer = useRef(null);
  const desktopSidebar = useRef(null);
  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase();

  useEffect(() => {
    if (!drawerOpen) return undefined;
    // Même seuil que les classes Tailwind md du bouton et de la barre latérale.
    const desktop = window.matchMedia('(min-width: 48rem)');
    const closeOnDesktop = () => {
      if (!desktop.matches) return;
      drawer.current?.close();
      const sidebar = desktopSidebar.current;
      (sidebar?.querySelector('[aria-current="page"]') ?? sidebar?.querySelector('nav a'))?.focus();
    };
    desktop.addEventListener('change', closeOnDesktop);
    closeOnDesktop();
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [drawerOpen]);

  function closeDrawer() {
    drawer.current?.close();
  }

  return (
    <div className="min-h-screen bg-background">
      <SkipLink />

      <aside
        ref={desktopSidebar}
        className="fixed inset-y-0 left-0 z-40 hidden w-72 flex-col bg-paper md:flex"
      >
        <SidebarBody eyebrow={eyebrow} items={items} cta={cta} navLabel={navLabel} />
      </aside>

      <dialog
        ref={drawer}
        id={drawerId}
        aria-label={navLabel}
        className="fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-72 max-w-full overflow-y-auto overscroll-contain bg-paper shadow-[0_12px_32px_rgba(26,28,28,0.12)] backdrop:bg-ink/40"
        onClose={(event) => setDrawerOpen(event.currentTarget.open)}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const controls = event.currentTarget.querySelectorAll('a[href], button:not([disabled])');
          const first = controls[0];
          const last = controls[controls.length - 1];
          const active = document.activeElement;
          if (event.shiftKey && active === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < left ||
            event.clientX >= right ||
            event.clientY < top ||
            event.clientY >= bottom
          )
            closeDrawer();
        }}
      >
        <div className="flex justify-end p-3">
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-lg text-on-card"
            aria-label="Fermer le menu"
            onClick={closeDrawer}
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <SidebarBody
          eyebrow={eyebrow}
          items={items}
          cta={cta}
          navLabel={`${navLabel} mobile`}
          onNavigate={closeDrawer}
        />
      </dialog>

      <div className="md:ml-72">
        <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-xl">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 md:px-8">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="inline-flex size-11 items-center justify-center rounded-lg text-on-card md:hidden"
                aria-label="Ouvrir le menu"
                aria-haspopup="dialog"
                aria-controls={drawerId}
                aria-expanded={drawerOpen}
                onClick={(event) => {
                  // Certains navigateurs ne focalisent pas un bouton activé au toucher.
                  event.currentTarget.focus();
                  drawer.current?.showModal();
                  setDrawerOpen(true);
                }}
              >
                <Menu aria-hidden="true" className="size-5" />
              </button>
              <BrandLockup size="md" tone="dark" showMark={false} />
            </div>
            <div className="flex items-center gap-3">
              <NotificationBell to={notificationsTo} />
              <span
                className="inline-flex size-10 items-center justify-center rounded-full bg-primary font-sans text-sm font-semibold text-primary-fg"
                aria-hidden="true"
              >
                {initials || 'EQ'}
              </span>
              <span className="sr-only">
                {user?.firstName} {user?.lastName}
              </span>
            </div>
          </div>
        </header>

        <main id="contenu" className="mx-auto max-w-7xl px-4 py-8 md:px-8 md:py-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** @param {{ eyebrow: string, items: Array<object>, cta: { to: string, label: string }, navLabel: string, onNavigate?: () => void }} props */
function SidebarBody({ eyebrow, items, cta, navLabel, onNavigate }) {
  return (
    <div className="flex h-full flex-col py-8">
      <div className="mb-8 px-8">
        <BrandLockup size="md" tone="dark" />
        <p className="mt-2 font-sans text-xs uppercase tracking-[0.18em] text-muted">{eyebrow}</p>
      </div>

      <nav aria-label={navLabel} className="flex-1 space-y-1">
        {items.map((item) => (
          <SidebarItem key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="px-6 pt-4">
        <Link
          to={cta.to}
          onClick={onNavigate}
          className="flex h-11 w-full items-center justify-center rounded-xl bg-primary font-sans text-sm font-semibold text-primary-fg hover:bg-primary-light"
        >
          {cta.label}
        </Link>
      </div>

      <div className="mt-4 px-3">
        <LogoutButton className="w-full justify-start" />
      </div>
    </div>
  );
}

/** @param {{ item: { to: string, label: string, icon: import('react').ComponentType<{ className?: string }>, end?: boolean }, onNavigate?: () => void }} props */
function SidebarItem({ item, onNavigate }) {
  const Icon = item.icon;

  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 py-3 font-sans text-sm transition-colors',
          isActive
            ? 'border-l-4 border-primary bg-card/60 pl-4 font-semibold text-primary'
            : 'border-l-4 border-transparent pl-5 text-muted hover:bg-card/50 hover:text-on-card'
        )
      }
    >
      <Icon aria-hidden="true" className="size-5" />
      {item.label}
    </NavLink>
  );
}
