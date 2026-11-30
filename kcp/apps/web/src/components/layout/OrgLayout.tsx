import { createContext, useContext, useEffect } from 'react';
import { Link, Outlet, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import type { OrgDetail } from '../../lib/types';
import { ErrorState, LoadingBlock, buttonClass } from '../ui';
import { ApiError } from '../../lib/api';

interface OrgValue {
  orgId: string;
  org: OrgDetail;
  can: (permission: string) => boolean;
  reload: () => void;
}
const OrgContext = createContext<OrgValue | null>(null);

export function useOrg(): OrgValue {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg doit être utilisé sous OrgLayout');
  return ctx;
}

/** Loads the organization named in the URL; the server answers 404 unless the user is an active member. */
export function OrgLayout() {
  const { orgId = '' } = useParams();
  const { data, error, loading, reload } = useAsync(() => api.get<OrgDetail>(`/orgs/${orgId}`), `org-${orgId}`);

  useEffect(() => {
    if (data) {
      try {
        localStorage.setItem('kcp:lastOrg', orgId);
      } catch {
        /* storage unavailable: harmless */
      }
    }
  }, [data, orgId]);

  if (loading) return <LoadingBlock label="Chargement de l’organisation…" />;
  if (error instanceof ApiError && error.status === 404) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-semibold text-navy-900">Organisation introuvable</h1>
        <p className="mt-2 text-sm text-slate-600">Cette organisation n’existe pas ou vous n’en êtes pas membre.</p>
        <Link to="/app" className={`${buttonClass('primary')} mt-6`}>Retour à mes organisations</Link>
      </div>
    );
  }
  if (error || !data) return <ErrorState error={error} retry={reload} />;
  const value: OrgValue = { orgId, org: data, can: (p) => data.permissions[p] === true, reload };
  return (
    <OrgContext.Provider value={value}>
      <Outlet />
    </OrgContext.Provider>
  );
}
