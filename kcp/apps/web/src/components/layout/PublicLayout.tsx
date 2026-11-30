import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { buttonClass } from '../ui';
import { Logo } from './AppLayout';

export function PublicLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-navy-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Link to="/"><Logo /></Link>
          <nav aria-label="Navigation publique" className="flex items-center gap-3">
            {user ? (
              <Link to="/app" className={buttonClass('primary', true)}>Ouvrir l’application</Link>
            ) : (
              <>
                <Link to="/connexion" className="text-sm font-medium text-slate-200 hover:text-white">Connexion</Link>
                <Link to="/inscription" className={buttonClass('primary', true)}>Créer un compte</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-6 text-xs text-slate-500 sm:px-6">
          KCP — Knowledge Continuity Platform. Projet en développement : les plans affichés sont des plans de démonstration, aucune facturation n’est active.
        </div>
      </footer>
    </div>
  );
}

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <PublicLayout>
      <main className="mx-auto flex max-w-md flex-col px-4 py-12">
        <h1 className="text-2xl font-semibold text-navy-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        <div className="mt-6 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
        {footer && <div className="mt-4 text-center text-sm text-slate-600">{footer}</div>}
      </main>
    </PublicLayout>
  );
}
