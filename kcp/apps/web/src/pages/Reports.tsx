import { HANDOVER_STATUSES } from '@kcp/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useOrg } from '../components/layout/OrgLayout';
import { Alert, Badge, Button, Card, DataTable, EmptyState, ErrorState, HandoverStatusBadge, ItemStatusBadge, LoadingBlock, PageHeader, Pagination, SelectField, Stat } from '../components/ui';
import { api, toQuery } from '../lib/api';
import { fmtDate, fmtDateTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import type { HandoverRow, Paged } from '../lib/types';
import { auditActionLabel, handoverStatusLabel, itemStatusLabel, participantRoleLabel, reasonLabel } from '../i18n/fr';

export function ReportsPage() {
  const { orgId } = useOrg();
  const [status, setStatus] = useState('COMPLETED');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAsync(() => api.get<Paged<HandoverRow>>(`/orgs/${orgId}/handovers${toQuery({ status, page, pageSize: 15 })}`), `rep-${orgId}-${status}-${page}`);
  return (
    <>
      <PageHeader title="Rapports et historique" description="Rapport de passation généré à partir des enregistrements réels : participants, éléments, clarifications, exceptions, dates de clôture." />
      <div className="mb-5 max-w-xs">
        <SelectField label="Statut des transmissions" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Toutes</option>{HANDOVER_STATUSES.map((s) => <option key={s} value={s}>{handoverStatusLabel[s]}</option>)}
        </SelectField>
      </div>
      {loading ? <LoadingBlock /> : error || !data ? <ErrorState error={error} retry={reload} /> : data.items.length === 0 ? (
        <EmptyState title="Aucune transmission" description="Les rapports finaux apparaissent ici une fois les transmissions clôturées. Vous pouvez aussi consulter un rapport provisoire depuis une transmission en cours." />
      ) : (
        <>
          <DataTable caption="Transmissions et rapports" head={['Transmission', 'Statut', 'Échéance', 'Clôture', 'Avancement', '']}>
            {data.items.map((h) => (
              <tr key={h.id}>
                <td className="px-4 py-3 font-medium text-navy-900">{h.title}</td>
                <td className="px-4 py-3"><HandoverStatusBadge status={h.status} /></td>
                <td className="px-4 py-3 text-slate-600">{fmtDate(h.deadline)}</td>
                <td className="px-4 py-3 text-slate-600">{fmtDate(h.completedAt)}</td>
                <td className="px-4 py-3 text-slate-600">{h.progress.percent} %</td>
                <td className="px-4 py-3 text-right"><Link className="text-accent-700 underline" to={`/app/o/${orgId}/rapports/${h.id}`}>{h.status === 'COMPLETED' ? 'Rapport final' : 'Rapport provisoire'}</Link></td>
              </tr>
            ))}
          </DataTable>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>
      )}
    </>
  );
}

interface Report {
  generatedAt: string; generatedBy: string; isFinal: boolean;
  organization: { name: string; type: string } | null;
  handover: { id: string; title: string; description: string; reason: string; status: string; priority: string; startDate: string | null; startedAt: string | null; deadline: string; completedAt: string | null; cancelledAt: string | null; cancelReason: string | null; durationDays: number | null };
  participants: { userId: string; name: string; email: string; role: string }[];
  totals: { items: number; mandatoryItems: number; validatedItems: number; mandatoryValidated: number; incompleteItems: number; clarificationRequests: number; comments: number; attachments: number; percent: number };
  items: { id: string; title: string; category: string; isMandatory: boolean; status: string; assignee: string | null; submittedAt: string | null; validatedAt: string | null; validatedBy: string | null; clarifications: number; attachments: number; blockedReason: string | null }[];
  incompleteItems: { id: string; title: string; status: string; isMandatory: boolean }[];
  clarifications: { itemTitle: string; requestedBy: string; at: string; comment: string | null }[];
  exceptions: { reason: string; recordedBy: string; at: string }[];
  timeline: { at: string; itemTitle: string; actor: string; from: string | null; to: string }[];
}

/** Print-optimized report: use the browser's "Print / Save as PDF" (window.print). */
export function ReportPage() {
  const { orgId } = useOrg();
  const { id = '' } = useParams();
  const { data, error, loading, reload } = useAsync(() => api.get<Report>(`/orgs/${orgId}/handovers/${id}/report`), `report-${id}`);
  if (loading) return <LoadingBlock label="Génération du rapport…" />;
  if (error || !data) return <ErrorState error={error} retry={reload} />;
  const r = data;
  return (
    <article className="print:text-black">
      <PageHeader title="Rapport de transmission" description={`${r.organization?.name ?? ''} — ${r.handover.title}`}
        actions={<><Button onClick={() => window.print()}>Imprimer / enregistrer en PDF</Button><Link to={`/app/o/${orgId}/transmissions/${id}`} className="inline-flex items-center rounded-md px-4 py-2 text-sm font-medium text-navy-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">Retour</Link></>} />
      {!r.isFinal && <div className="mb-4 print:hidden"><Alert tone="warning" title="Rapport provisoire">La transmission n’est pas clôturée : ces chiffres reflètent l’état actuel.</Alert></div>}
      {!r.isFinal && <p className="mb-4 hidden font-semibold print:block">RAPPORT PROVISOIRE — transmission non clôturée</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
        <Stat label="Éléments" value={r.totals.items} hint={`${r.totals.mandatoryItems} obligatoires`} />
        <Stat label="Validés" value={`${r.totals.validatedItems} (${r.totals.percent} %)`} tone="ok" />
        <Stat label="Non terminés" value={r.totals.incompleteItems} tone={r.totals.incompleteItems > 0 ? 'warn' : undefined} />
        <Stat label="Clarifications" value={r.totals.clarificationRequests} hint={`${r.totals.comments} message(s) · ${r.totals.attachments} fichier(s)`} />
      </div>

      <div className="mt-6 space-y-6">
        <Card title="Informations générales">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-slate-500">Statut</dt><dd><Badge tone={r.handover.status === 'COMPLETED' ? 'green' : 'amber'}>{handoverStatusLabel[r.handover.status]}</Badge></dd></div>
            <div><dt className="text-xs text-slate-500">Motif</dt><dd>{reasonLabel[r.handover.reason]}</dd></div>
            <div><dt className="text-xs text-slate-500">Début</dt><dd>{fmtDate(r.handover.startedAt ?? r.handover.startDate)}</dd></div>
            <div><dt className="text-xs text-slate-500">Échéance prévue</dt><dd>{fmtDate(r.handover.deadline)}</dd></div>
            <div><dt className="text-xs text-slate-500">Date de clôture</dt><dd>{fmtDate(r.handover.completedAt ?? r.handover.cancelledAt)}</dd></div>
            <div><dt className="text-xs text-slate-500">Durée</dt><dd>{r.handover.durationDays != null ? `${r.handover.durationDays} jour(s)` : '—'}</dd></div>
          </dl>
          {r.handover.description && <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">{r.handover.description}</p>}
          {r.handover.cancelReason && <p className="mt-2 text-sm">Motif d’annulation : {r.handover.cancelReason}</p>}
        </Card>

        <Card title="Participants">
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {r.participants.map((p) => <li key={`${p.userId}-${p.role}`}><strong>{p.name}</strong> — {participantRoleLabel[p.role]}</li>)}
          </ul>
        </Card>

        <section aria-labelledby="items-title">
          <h2 id="items-title" className="mb-2 text-sm font-semibold text-navy-800">Éléments transmis</h2>
          <DataTable caption="Éléments de la transmission" head={['Élément', 'Catégorie', 'Statut', 'Transmetteur', 'Validé par', 'Clarif.']}>
            {r.items.map((i) => (
              <tr key={i.id}>
                <td className="px-4 py-2">{i.title}{!i.isMandatory && <span className="ml-1 text-xs text-slate-500">(facultatif)</span>}</td>
                <td className="px-4 py-2 text-slate-600">{i.category}</td>
                <td className="px-4 py-2"><ItemStatusBadge status={i.status} /></td>
                <td className="px-4 py-2 text-slate-600">{i.assignee ?? '—'}</td>
                <td className="px-4 py-2 text-slate-600">{i.validatedBy ? `${i.validatedBy} (${fmtDate(i.validatedAt)})` : '—'}</td>
                <td className="px-4 py-2 text-slate-600">{i.clarifications}</td>
              </tr>
            ))}
          </DataTable>
        </section>

        {r.incompleteItems.length > 0 && (
          <Card title="Éléments non terminés">
            <ul className="list-disc pl-5 text-sm">{r.incompleteItems.map((i) => <li key={i.id}>{i.title} — <ItemStatusBadge status={i.status} />{i.isMandatory ? ' (obligatoire)' : ''}</li>)}</ul>
          </Card>
        )}
        {r.clarifications.length > 0 && (
          <Card title="Clarifications demandées">
            <ul className="space-y-2 text-sm">{r.clarifications.map((c, idx) => <li key={idx}><strong>{c.itemTitle}</strong> — demandée par {c.requestedBy} le {fmtDateTime(c.at)}{c.comment ? <> : « {c.comment} »</> : null}</li>)}</ul>
          </Card>
        )}
        <Card title="Exceptions de clôture">
          {r.exceptions.length === 0 ? <p className="text-sm text-slate-600">Aucune exception : tous les éléments obligatoires étaient validés.</p> : (
            <ul className="space-y-2 text-sm">{r.exceptions.map((e, idx) => <li key={idx}>« {e.reason} » — {e.recordedBy}, {fmtDateTime(e.at)}</li>)}</ul>
          )}
        </Card>
        <Card title="Chronologie des statuts">
          {r.timeline.length === 0 ? <p className="text-sm text-slate-600">Aucun événement.</p> : (
            <ol className="space-y-1 text-sm">{r.timeline.map((t, idx) => <li key={idx}>{fmtDateTime(t.at)} — {t.actor} : « {t.itemTitle} » {t.from ? `${itemStatusLabel[t.from]} → ` : ''}{itemStatusLabel[t.to]}</li>)}</ol>
          )}
        </Card>
      </div>
      <p className="mt-8 text-xs text-slate-500">Rapport généré le {fmtDateTime(r.generatedAt)} par {r.generatedBy} à partir des enregistrements de la base de données. « Validé » = réception et compréhension confirmées par le successeur ; la plateforme ne prouve pas la compréhension. Référence d’audit : {auditActionLabel['report.generated']}.</p>
    </article>
  );
}
