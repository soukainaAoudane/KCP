import { HANDOVER_REASONS, HANDOVER_STATUSES, PRIORITIES } from '@kcp/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOrg } from '../components/layout/OrgLayout';
import { Alert, Button, Card, EmptyState, ErrorState, HandoverStatusBadge, LinkButton, LoadingBlock, PageHeader, Pagination, PriorityBadge, ProgressBar, SelectField, TextAreaField, TextField } from '../components/ui';
import { api, toQuery } from '../lib/api';
import { daysFromNow, fmtDate, toInputDate } from '../lib/format';
import { useAction, useAsync } from '../lib/hooks';
import type { HandoverRow, Member, Paged } from '../lib/types';
import { handoverStatusLabel, participantRoleLabel, priorityLabel, reasonLabel } from '../i18n/fr';

export function HandoversListPage() {
  const { orgId, can } = useOrg();
  const base = `/app/o/${orgId}`;
  const [filters, setFilters] = useState({ status: '', priority: '', q: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAsync(
    () => api.get<Paged<HandoverRow>>(`/orgs/${orgId}/handovers${toQuery({ ...applied, page, pageSize: 12 })}`),
    `ho-${orgId}-${JSON.stringify(applied)}-${page}`,
  );
  const submit = (e: FormEvent) => { e.preventDefault(); setPage(1); setApplied(filters); };
  return (
    <>
      <PageHeader
        title="Transmissions"
        description="Passations de responsabilités entre personnes, avec checklist, validation et traçabilité."
        actions={can('handover.create') ? <LinkButton to={`${base}/transmissions/nouvelle`}>Nouvelle transmission</LinkButton> : undefined}
      />
      <form onSubmit={submit} role="search" className="mb-5 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-4">
        <TextField label="Rechercher" type="search" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Titre…" />
        <SelectField label="Statut" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">Tous</option>{HANDOVER_STATUSES.map((s) => <option key={s} value={s}>{handoverStatusLabel[s]}</option>)}
        </SelectField>
        <SelectField label="Priorité" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
          <option value="">Toutes</option>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
        </SelectField>
        <div className="flex items-end"><Button type="submit">Filtrer</Button></div>
      </form>
      {loading ? <LoadingBlock /> : error || !data ? <ErrorState error={error} retry={reload} /> : data.items.length === 0 ? (
        <EmptyState
          title="Aucune transmission"
          description={can('handover.create') ? 'Créez une transmission pour structurer le passage de relais : éléments à transmettre, responsables, échéances.' : 'Vous n’êtes participant d’aucune transmission pour le moment.'}
          action={can('handover.create') ? <LinkButton to={`${base}/transmissions/nouvelle`}>Créer une transmission</LinkButton> : undefined}
        />
      ) : (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {data.items.map((h) => {
              const late = h.status !== 'COMPLETED' && h.status !== 'CANCELLED' && daysFromNow(h.deadline) < 0;
              return (
                <li key={h.id}>
                  <Link to={`${base}/transmissions/${h.id}`} className="block rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex flex-wrap items-center gap-2"><HandoverStatusBadge status={h.status} /><PriorityBadge priority={h.priority} />{late && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">Échéance dépassée</span>}</div>
                    <h2 className="mt-3 text-base font-semibold text-navy-900">{h.title}</h2>
                    <p className="text-xs text-slate-500">{reasonLabel[h.reason]} · échéance {fmtDate(h.deadline)}</p>
                    <div className="mt-4"><ProgressBar percent={h.progress.percent} label={`${h.progress.validated}/${h.progress.total} éléments validés`} /></div>
                    <p className="mt-3 truncate text-xs text-slate-600">{h.participants.map((p) => `${p.name} (${participantRoleLabel[p.role]?.toLowerCase()})`).join(' · ')}</p>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>
      )}
    </>
  );
}

interface Template { id: string; name: string; description: string | null; itemCount: number; isGlobal: boolean }

function PersonPicker({ legend, members, selected, disabledIds, onToggle }: { legend: string; members: Member[]; selected: string[]; disabledIds: string[]; onToggle: (id: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-navy-800">{legend}</legend>
      <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-slate-200 p-2 sm:grid-cols-2">
        {members.map((m) => (
          <label key={m.userId} className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm ${disabledIds.includes(m.userId) ? 'text-slate-400' : 'hover:bg-slate-50'}`}>
            <input type="checkbox" disabled={disabledIds.includes(m.userId)} checked={selected.includes(m.userId)} onChange={() => onToggle(m.userId)} className="h-4 w-4 rounded border-slate-300 text-accent-600" />
            <span className="truncate">{m.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function HandoverWizardPage() {
  const { orgId } = useOrg();
  const navigate = useNavigate();
  const members = useAsync(() => api.get<{ items: Member[] }>(`/orgs/${orgId}/members`), `members-${orgId}`);
  const templates = useAsync(() => api.get<{ items: Template[] }>(`/orgs/${orgId}/templates`), `templates-${orgId}`);
  const [step, setStep] = useState(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const [f, setF] = useState({ title: '', description: '', reason: 'EMPLOYEE_DEPARTURE', priority: 'MEDIUM', startDate: '', deadline: '', templateId: '' });
  const [transmitters, setTransmitters] = useState<string[]>([]);
  const [successors, setSuccessors] = useState<string[]>([]);
  const [supervisors, setSupervisors] = useState<string[]>([]);
  const { run, busy, error } = useAction();

  if (members.loading || templates.loading) return <LoadingBlock />;
  if (members.error || !members.data) return <ErrorState error={members.error} retry={members.reload} />;
  const active = members.data.items.filter((m) => m.status === 'ACTIVE');
  const toggle = (list: string[], set: (v: string[]) => void) => (id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const nameOf = (id: string) => active.find((m) => m.userId === id)?.name ?? id;

  const next = () => {
    if (step === 1) {
      if (f.title.trim().length < 3) return setStepError('Le titre doit contenir au moins 3 caractères.');
      if (!f.deadline) return setStepError('Indiquez une échéance.');
      if (f.startDate && f.deadline < f.startDate) return setStepError('L’échéance doit suivre la date de début.');
    }
    if (step === 2) {
      if (transmitters.length === 0) return setStepError('Choisissez au moins un transmetteur.');
      if (successors.length === 0) return setStepError('Choisissez au moins un successeur.');
    }
    setStepError(null);
    setStep(step + 1);
  };
  const create = () =>
    void run(async () => {
      const res = await api.post<{ id: string }>(`/orgs/${orgId}/handovers`, {
        title: f.title, description: f.description, reason: f.reason, priority: f.priority,
        startDate: f.startDate || undefined, deadline: f.deadline, templateId: f.templateId || undefined,
        transmitterIds: transmitters, successorIds: successors, supervisorIds: supervisors,
      });
      navigate(`/app/o/${orgId}/transmissions/${res.id}`);
    });
  const selectedTemplate = templates.data?.items.find((t) => t.id === f.templateId);

  return (
    <>
      <PageHeader title="Nouvelle transmission" description="Trois étapes : informations, participants, modèle. La transmission est créée en brouillon ; vous la démarrerez ensuite." />
      <ol className="mb-6 flex gap-2 text-sm" aria-label="Étapes">
        {['Informations', 'Participants', 'Modèle et validation'].map((label, i) => (
          <li key={label} aria-current={step === i + 1 ? 'step' : undefined} className={`flex-1 rounded-md px-3 py-2 text-center font-medium ${step === i + 1 ? 'bg-accent-600 text-white' : step > i + 1 ? 'bg-accent-50 text-accent-700' : 'bg-slate-100 text-slate-500'}`}>{i + 1}. {label}</li>
        ))}
      </ol>
      <Card className="max-w-3xl">
        {(stepError || error) && <div className="mb-4"><Alert tone="error">{stepError ?? error}</Alert></div>}
        {step === 1 && (
          <div className="space-y-4">
            <TextField label="Titre" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ex. Passation de la présidence du club" />
            <TextAreaField label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} hint="Contexte et objectifs de la transmission." />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Motif" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{HANDOVER_REASONS.map((r) => <option key={r} value={r}>{reasonLabel[r]}</option>)}</SelectField>
              <SelectField label="Priorité" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}</SelectField>
              <TextField label="Date de début" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
              <TextField label="Échéance" type="date" required value={f.deadline} min={toInputDate(new Date())} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-5">
            <PersonPicker legend="Transmetteur(s) — la personne qui part ou change de rôle" members={active} selected={transmitters} disabledIds={successors} onToggle={toggle(transmitters, setTransmitters)} />
            <PersonPicker legend="Successeur(s) — la personne qui reprend" members={active} selected={successors} disabledIds={transmitters} onToggle={toggle(successors, setSuccessors)} />
            <PersonPicker legend="Superviseur(s) — facultatif" members={active} selected={supervisors} disabledIds={[]} onToggle={toggle(supervisors, setSupervisors)} />
          </div>
        )}
        {step === 3 && (
          <div className="space-y-5">
            <SelectField label="Modèle de checklist" value={f.templateId} onChange={(e) => setF({ ...f, templateId: e.target.value })} hint="Les éléments du modèle sont copiés dans la transmission ; vous pourrez les modifier et en ajouter.">
              <option value="">Aucun (checklist vide)</option>
              {templates.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.itemCount} éléments</option>)}
            </SelectField>
            {selectedTemplate?.description && <p className="text-sm text-slate-600">{selectedTemplate.description}</p>}
            <dl className="grid gap-2 rounded-md bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Titre</dt><dd className="font-medium">{f.title}</dd></div>
              <div><dt className="text-xs text-slate-500">Échéance</dt><dd className="font-medium">{fmtDate(f.deadline)}</dd></div>
              <div><dt className="text-xs text-slate-500">Transmetteur(s)</dt><dd className="font-medium">{transmitters.map(nameOf).join(', ')}</dd></div>
              <div><dt className="text-xs text-slate-500">Successeur(s)</dt><dd className="font-medium">{successors.map(nameOf).join(', ')}</dd></div>
              <div><dt className="text-xs text-slate-500">Superviseur(s)</dt><dd className="font-medium">{supervisors.length ? supervisors.map(nameOf).join(', ') : 'Aucun'}</dd></div>
            </dl>
          </div>
        )}
        <div className="mt-6 flex justify-between">
          <Button variant="secondary" disabled={step === 1} onClick={() => { setStepError(null); setStep(step - 1); }}>Précédent</Button>
          {step < 3 ? <Button onClick={next}>Suivant</Button> : <Button loading={busy} onClick={create}>Créer la transmission</Button>}
        </div>
      </Card>
    </>
  );
}
