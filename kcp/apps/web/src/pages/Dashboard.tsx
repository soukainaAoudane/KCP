import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useOrg } from '../components/layout/OrgLayout';
import { Card, EmptyState, ErrorState, LinkButton, LoadingBlock, PageHeader, Stat } from '../components/ui';
import { api } from '../lib/api';
import { daysFromNow, fmtDate, fmtDateTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { auditActionLabel, itemStatusLabel, priorityLabel } from '../i18n/fr';

interface ItemRef { id: string; title: string; dueDate: string | null; status: string; assignee: { id: string; name: string } | null; handover: { id: string; title: string } }
interface DashboardData {
  counters: Record<string, number | null>;
  itemsByStatus: Record<string, number>;
  overdueItems: ItemRef[];
  upcomingDeadlines: { handovers: { id: string; title: string; deadline: string; priority: string }[]; items: ItemRef[] };
  recentActivity: { id: string; action: string; actor: { name: string } | null; createdAt: string; metadata: { title?: string } | null }[];
}

export function HomeRedirect() {
  const { organizations } = useAuth();
  let last: string | null = null;
  try {
    last = localStorage.getItem('kcp:lastOrg');
  } catch {
    /* ignore */
  }
  const target = organizations.find((o) => o.id === last) ?? organizations[0];
  return <Navigate to={target ? `/app/o/${target.id}` : '/onboarding'} replace />;
}

export function OrgDashboardPage() {
  const { orgId, org, can } = useOrg();
  const { data, error, loading, reload } = useAsync(() => api.get<DashboardData>(`/orgs/${orgId}/dashboard`), `dash-${orgId}`);
  if (loading) return <LoadingBlock />;
  if (error || !data) return <ErrorState error={error} retry={reload} />;
  const c = data.counters;
  const base = `/app/o/${orgId}`;
  const noActivity = (c.activeHandovers ?? 0) + (c.draftHandovers ?? 0) + (c.completedHandovers ?? 0) === 0;
  const total = Object.values(data.itemsByStatus).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader
        title={org.name}
        description="Vue d’ensemble des transmissions en cours, calculée à partir des données réelles de l’organisation."
        actions={can('handover.create') ? <LinkButton to={`${base}/transmissions/nouvelle`}>Nouvelle transmission</LinkButton> : undefined}
      />
      {noActivity && (
        <div className="mb-6">
          <EmptyState
            title="Aucune transmission pour le moment"
            description="Créez une transmission à partir d’un modèle pour lister ce qui doit être transmis, assigner les responsables et suivre la validation."
            action={can('handover.create') ? <LinkButton to={`${base}/transmissions/nouvelle`}>Créer la première transmission</LinkButton> : undefined}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Transmissions actives" value={c.activeHandovers ?? 0} hint={`${c.draftHandovers ?? 0} brouillon(s) · ${c.completedHandovers ?? 0} terminée(s)`} />
        <Stat label="À relire" value={c.itemsAwaitingReview ?? 0} hint="Éléments soumis en attente de validation" />
        <Stat label="Éléments en retard" value={c.overdueItems ?? 0} tone={(c.overdueItems ?? 0) > 0 ? 'warn' : 'ok'} />
        <Stat label="Fiches de connaissance" value={c.knowledgeEntries ?? 0} hint={c.archivedKnowledgeEntries != null ? `${c.archivedKnowledgeEntries} archivée(s)` : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Éléments en retard">
          {data.overdueItems.length === 0 ? <p className="text-sm text-slate-600">Aucun élément en retard.</p> : (
            <ul className="divide-y divide-slate-100">
              {data.overdueItems.map((i) => (
                <li key={i.id} className="py-2 text-sm">
                  <Link className="font-medium text-navy-800 hover:underline" to={`${base}/transmissions/${i.handover.id}`}>{i.title}</Link>
                  <p className="text-xs text-slate-500">{i.handover.title} · {i.assignee?.name ?? 'Non assigné'} · échéance {fmtDate(i.dueDate)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Échéances à venir">
          {data.upcomingDeadlines.handovers.length + data.upcomingDeadlines.items.length === 0 ? <p className="text-sm text-slate-600">Aucune échéance dans les 14 prochains jours.</p> : (
            <ul className="divide-y divide-slate-100">
              {data.upcomingDeadlines.handovers.map((h) => (
                <li key={h.id} className="py-2 text-sm">
                  <Link className="font-medium text-navy-800 hover:underline" to={`${base}/transmissions/${h.id}`}>{h.title}</Link>
                  <p className="text-xs text-slate-500">Échéance de la transmission {fmtDate(h.deadline)} (J{daysFromNow(h.deadline) >= 0 ? '-' : '+'}{Math.abs(daysFromNow(h.deadline))}) · priorité {priorityLabel[h.priority]?.toLowerCase()}</p>
                </li>
              ))}
              {data.upcomingDeadlines.items.map((i) => (
                <li key={i.id} className="py-2 text-sm">
                  <Link className="font-medium text-navy-800 hover:underline" to={`${base}/transmissions/${i.handover.id}`}>{i.title}</Link>
                  <p className="text-xs text-slate-500">Élément · {i.assignee?.name ?? 'Non assigné'} · échéance {fmtDate(i.dueDate)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Répartition des éléments (transmissions actives)">
          {total === 0 ? <p className="text-sm text-slate-600">Aucun élément en cours de transmission.</p> : (
            <ul className="space-y-2">
              {Object.entries(data.itemsByStatus).map(([status, n]) => (
                <li key={status} className="text-sm">
                  <div className="flex justify-between"><span>{itemStatusLabel[status] ?? status}</span><span className="font-medium">{n}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-accent-600" style={{ width: `${Math.round((n / total) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Activité récente">
          {data.recentActivity.length === 0 ? <p className="text-sm text-slate-600">Aucune activité enregistrée.</p> : (
            <ul className="divide-y divide-slate-100">
              {data.recentActivity.map((a) => (
                <li key={a.id} className="py-2 text-sm">
                  <span className="font-medium">{auditActionLabel[a.action] ?? a.action}</span>
                  {a.metadata?.title ? <span className="text-slate-600"> — {a.metadata.title}</span> : null}
                  <p className="text-xs text-slate-500">{a.actor?.name ?? 'Système'} · {fmtDateTime(a.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

interface TaskItem { id: string; title: string; status: string; dueDate: string | null; overdue: boolean; kind: 'TRANSMIT' | 'REVIEW'; organization: { id: string; name: string }; handover: { id: string; title: string }; link: string }
interface TasksData { toTransmit: TaskItem[]; toReview: TaskItem[]; nextActions: TaskItem[]; upcomingDeadlines: { id: string; title: string; deadline: string; organization: { name: string }; link: string }[] }

function TaskList({ items, empty }: { items: TaskItem[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-slate-600">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((t) => (
        <li key={`${t.kind}-${t.id}`} className="py-2 text-sm">
          <Link className="font-medium text-navy-800 hover:underline" to={t.link}>{t.title}</Link>
          <p className="text-xs text-slate-500">
            {t.organization.name} · {t.handover.title} · {itemStatusLabel[t.status] ?? t.status}
            {t.dueDate ? ` · échéance ${fmtDate(t.dueDate)}` : ''}
            {t.overdue ? ' · EN RETARD' : ''}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function MyTasksPage() {
  const { data, error, loading, reload } = useAsync(() => api.get<TasksData>('/me/tasks'), 'my-tasks');
  if (loading) return <LoadingBlock />;
  if (error || !data) return <ErrorState error={error} retry={reload} />;
  return (
    <>
      <PageHeader title="Mes tâches" description="Ce que vous devez transmettre ou relire, toutes organisations confondues." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Prochaines actions"><TaskList items={data.nextActions} empty="Rien d’urgent : vous êtes à jour." /></Card>
        <Card title="Échéances de transmission (14 jours)">
          {data.upcomingDeadlines.length === 0 ? <p className="text-sm text-slate-600">Aucune échéance proche.</p> : (
            <ul className="divide-y divide-slate-100">
              {data.upcomingDeadlines.map((d) => (
                <li key={d.id} className="py-2 text-sm"><Link className="font-medium text-navy-800 hover:underline" to={d.link}>{d.title}</Link><p className="text-xs text-slate-500">{d.organization.name} · {fmtDate(d.deadline)}</p></li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={`À transmettre (${data.toTransmit.length})`}><TaskList items={data.toTransmit} empty="Aucun élément ne vous est assigné." /></Card>
        <Card title={`À relire et valider (${data.toReview.length})`}><TaskList items={data.toReview} empty="Aucune soumission en attente de votre revue." /></Card>
      </div>
    </>
  );
}
