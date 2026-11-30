import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { orgTypeLabel } from '../../i18n/fr';
import { Icon } from '../ui';

const link = ({ isActive }: { isActive: boolean }): string =>
  `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'
  }`;

export function Logo({ dark = true }: { dark?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-500 text-sm font-bold text-white" aria-hidden="true">K</span>
      <span className={`text-lg font-semibold tracking-tight ${dark ? 'text-white' : 'text-navy-900'}`}>KCP</span>
    </span>
  );
}

export function AppLayout() {
  const { user, organizations, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const match = useMatch('/app/o/:orgId/*');
  const orgId = match?.params.orgId;
  const [open, setOpen] = useState(false);
  const unread = useAsync(() => api.get<{ unread: number }>('/notifications/unread-count'), `unread:${location.pathname}`);

  useEffect(() => setOpen(false), [location.pathname]);

  const base = orgId ? `/app/o/${orgId}` : '';
  const count = unread.data?.unread ?? 0;

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-900 px-4 py-5">
      <Link to="/app" className="mb-6 px-1"><Logo /></Link>

      <div className="mb-4">
        <label htmlFor="org-switcher" className="mb-1 block px-1 text-xs font-medium uppercase tracking-wide text-slate-400">Organisation</label>
        <select
          id="org-switcher"
          value={orgId ?? ''}
          onChange={(e) => (e.target.value === '__new' ? navigate('/onboarding') : navigate(`/app/o/${e.target.value}`))}
          className="block w-full rounded-md border-0 bg-navy-800 py-2 pl-3 pr-8 text-sm text-white ring-1 ring-inset ring-white/10 focus:ring-2 focus:ring-accent-500"
        >
          {!orgId && <option value="">Choisir…</option>}
          {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          <option value="__new">+ Nouvelle organisation</option>
        </select>
        {orgId && <p className="mt-1 px-1 text-xs text-slate-400">{orgTypeLabel[organizations.find((o) => o.id === orgId)?.type ?? ''] ?? ''}</p>}
      </div>

      <nav aria-label="Navigation principale" className="flex-1 space-y-1 overflow-y-auto">
        {orgId && (
          <>
            <NavLink to={base} end className={link}><Icon name="home" />Tableau de bord</NavLink>
            <NavLink to={`${base}/transmissions`} className={link}><Icon name="flow" />Transmissions</NavLink>
            <NavLink to={`${base}/connaissances`} className={link}><Icon name="book" />Bibliothèque</NavLink>
            <NavLink to={`${base}/membres`} className={link}><Icon name="users" />Membres</NavLink>
            <NavLink to={`${base}/rapports`} className={link}><Icon name="report" />Rapports</NavLink>
            <NavLink to={`${base}/parametres`} className={link}><Icon name="settings" />Paramètres</NavLink>
            <div className="my-3 border-t border-white/10" />
          </>
        )}
        <NavLink to="/app/taches" className={link}><Icon name="tasks" />Mes tâches</NavLink>
        <NavLink to="/app/notifications" className={link}>
          <Icon name="bell" />Notifications
          {count > 0 && <span className="ml-auto rounded-full bg-accent-500 px-2 py-0.5 text-xs font-semibold text-white" aria-label={`${count} non lue(s)`}>{count}</span>}
        </NavLink>
        <NavLink to="/app/profil" className={link}><Icon name="user" />Mon profil</NavLink>
      </nav>

      <div className="mt-4 border-t border-white/10 pt-4">
        <p className="truncate px-1 text-sm font-medium text-white">{user?.name}</p>
        <p className="truncate px-1 text-xs text-slate-400">{user?.email}</p>
        <button
          type="button"
          onClick={() => { void logout().then(() => navigate('/')); }}
          className="mt-3 w-full rounded-md px-3 py-2 text-left text-sm text-slate-300 hover:bg-white/5 hover:text-white"
        >
          Se déconnecter
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm">
        Aller au contenu principal
      </a>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-navy-900 px-4 py-3 lg:hidden print:hidden">
        <Logo />
        <button
          type="button" aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={open} aria-controls="sidebar"
          onClick={() => setOpen((v) => !v)} className="rounded-md p-2 text-white hover:bg-white/10"
        >
          <Icon name={open ? 'x' : 'menu'} />
        </button>
      </header>
      {open && <div className="fixed inset-0 z-30 bg-navy-900/50 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside id="sidebar" className={`fixed inset-y-0 left-0 z-40 w-64 transform transition-transform lg:translate-x-0 print:hidden ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        {sidebar}
      </aside>
      <main id="contenu" className="lg:pl-64 print:pl-0">
        <div className="mx-auto max-w-6xl p-4 sm:p-8 print:max-w-none print:p-0"><Outlet /></div>
      </main>
    </div>
  );
}
