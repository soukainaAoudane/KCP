import { useState } from 'react';
import { useOrg } from '../components/layout/OrgLayout';
import { Alert, Badge, Button, Card, CheckboxField, DataTable, Dialog, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, ProgressBar, SelectField, TextAreaField, TextField } from '../components/ui';
import { api, toQuery } from '../lib/api';
import { fmtBytes, fmtDateTime } from '../lib/format';
import { useAction, useAsync } from '../lib/hooks';
import type { Category, Paged } from '../lib/types';
import { auditActionLabel, orgTypeLabel, planFeatureLabel } from '../i18n/fr';

type Tab = 'general' | 'categories' | 'templates' | 'plan' | 'audit';

function GeneralTab() {
  const { orgId, org, can, reload } = useOrg();
  const [name, setName] = useState(org.name);
  const [days, setDays] = useState(String(org.settings.reminderDays));
  const [saved, setSaved] = useState(false);
  const { run, busy, error } = useAction();
  const editable = can('org.update');
  return (
    <Card title="Informations de l’organisation" className="max-w-2xl">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.patch(`/orgs/${orgId}`, { name, settings: { reminderDays: Number(days) } }); setSaved(true); reload(); }); }}>
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">Paramètres enregistrés.</Alert>}
        <TextField label="Nom" value={name} disabled={!editable} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
        <TextField label="Type" value={orgTypeLabel[org.type] ?? org.type} disabled readOnly hint="Le type détermine les modèles proposés et ne peut pas être changé." />
        <TextField label="Rappel d’échéance (jours avant)" type="number" min={1} max={30} value={days} disabled={!editable} onChange={(e) => { setDays(e.target.value); setSaved(false); }} hint="Une notification est créée pour les éléments qui vous sont assignés lorsque leur échéance approche." />
        {editable ? <Button type="submit" loading={busy}>Enregistrer</Button> : <p className="text-sm text-slate-600">Seul un administrateur peut modifier ces paramètres.</p>}
      </form>
    </Card>
  );
}

function CategoriesTab() {
  const { orgId, can } = useOrg();
  const cats = useAsync(() => api.get<{ items: Category[] }>(`/orgs/${orgId}/categories`), `cats-${orgId}`);
  const [name, setName] = useState('');
  const { run, busy, error } = useAction();
  if (cats.loading) return <LoadingBlock />;
  if (cats.error || !cats.data) return <ErrorState error={cats.error} retry={cats.reload} />;
  return (
    <div className="grid max-w-3xl gap-6">
      <Card title="Catégories de la bibliothèque">
        {error && <div className="mb-3"><Alert tone="error">{error}</Alert></div>}
        <ul className="divide-y divide-slate-100">
          {cats.data.items.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2 text-sm">
              <span className={c.archived ? 'text-slate-400 line-through' : ''}>{c.name} {c.isSystem && <Badge>Standard</Badge>}</span>
              {can('category.manage') && <button type="button" className="text-xs text-accent-700 underline" onClick={() => void run(async () => { await api.patch(`/orgs/${orgId}/categories/${c.id}`, { archived: !c.archived }); cats.reload(); })}>{c.archived ? 'Réactiver' : 'Archiver'}</button>}
            </li>
          ))}
        </ul>
      </Card>
      {can('category.manage') && (
        <Card title="Nouvelle catégorie">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.post(`/orgs/${orgId}/categories`, { name }); setName(''); cats.reload(); }); }}>
            <div className="flex-1"><TextField label="Nom" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <Button type="submit" loading={busy} disabled={name.trim().length < 2}>Ajouter</Button>
          </form>
        </Card>
      )}
    </div>
  );
}

interface TemplateRow { id: string; name: string; description: string | null; itemCount: number; isGlobal: boolean }
function TemplatesTab() {
  const { orgId, can } = useOrg();
  const list = useAsync(() => api.get<{ items: TemplateRow[] }>(`/orgs/${orgId}/templates`), `templates-${orgId}`);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [rows, setRows] = useState([{ title: '', category: '', isMandatory: true }]);
  const { run, busy, error } = useAction();
  if (list.loading) return <LoadingBlock />;
  if (list.error || !list.data) return <ErrorState error={list.error} retry={list.reload} />;
  const valid = form.name.trim().length >= 3 && rows.length > 0 && rows.every((r) => r.title.trim().length >= 3 && r.category.trim());
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-slate-600">Les modèles alimentent la checklist d’une nouvelle transmission. Les modèles standard sont fournis ; vous pouvez créer les vôtres.</p>
      {can('template.manage') && <Button variant="secondary" onClick={() => setOpen(true)}>Créer un modèle</Button>}
      {list.data.items.length === 0 ? <EmptyState title="Aucun modèle" /> : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {list.data.items.map((t) => (
            <li key={t.id} className="px-4 py-3 text-sm"><span className="font-medium text-navy-900">{t.name}</span> <Badge tone={t.isGlobal ? 'slate' : 'teal'}>{t.isGlobal ? 'Standard' : 'Personnalisé'}</Badge><p className="text-xs text-slate-500">{t.itemCount} élément(s){t.description ? ` · ${t.description}` : ''}</p></li>
          ))}
        </ul>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Nouveau modèle" wide
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Annuler</Button><Button loading={busy} disabled={!valid} onClick={() => void run(async () => { await api.post(`/orgs/${orgId}/templates`, { name: form.name, description: form.description || undefined, items: rows }); setOpen(false); setForm({ name: '', description: '' }); setRows([{ title: '', category: '', isMandatory: true }]); list.reload(); })}>Créer le modèle</Button></>}>
        <div className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Nom du modèle" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextAreaField label="Description" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-navy-800">Éléments</legend>
            <div className="space-y-3">
              {rows.map((r, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
                  <TextField label={`Élément ${i + 1}`} value={r.title} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <TextField label="Catégorie" value={r.category} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))} />
                  <div className="pb-2"><CheckboxField label="Obligatoire" checked={r.isMandatory} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, isMandatory: e.target.checked } : x)))} /></div>
                  <Button variant="ghost" small disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Supprimer l’élément ${i + 1}`}>Retirer</Button>
                </div>
              ))}
            </div>
            <div className="mt-3"><Button variant="secondary" small onClick={() => setRows([...rows, { title: '', category: rows[rows.length - 1]?.category ?? '', isMandatory: true }])}>Ajouter un élément</Button></div>
          </fieldset>
        </div>
      </Dialog>
    </div>
  );
}

interface PlanData { notice: string; plan: { code: string; name: string; features: Record<string, boolean> } | null; limits: { maxMembers: number; maxStorageMb: number } | null; usage: { members: number; pendingInvitations: number; storageBytes: number } }
function PlanTab() {
  const { orgId, can } = useOrg();
  const { data, error, loading, reload } = useAsync(() => (can('plan.read') ? api.get<PlanData>(`/orgs/${orgId}/plan`) : Promise.resolve(null)), `plan-${orgId}`);
  if (loading) return <LoadingBlock />;
  if (!can('plan.read')) return <Alert tone="info">Les informations d’abonnement sont réservées aux administrateurs et responsables.</Alert>;
  if (error || !data) return <ErrorState error={error} retry={reload} />;
  const memberPct = data.limits ? Math.min(100, Math.round(((data.usage.members + data.usage.pendingInvitations) / data.limits.maxMembers) * 100)) : 0;
  const storagePct = data.limits ? Math.min(100, Math.round((data.usage.storageBytes / (data.limits.maxStorageMb * 1024 * 1024)) * 100)) : 0;
  return (
    <div className="max-w-2xl space-y-4">
      <Alert tone="warning" title="Plan de démonstration">{data.notice} Aucun paiement n’est intégré ; les limites ci-dessous sont appliquées à titre de démonstration.</Alert>
      <Card title={`Plan ${data.plan?.name ?? ''}`}>
        <div className="space-y-4">
          <ProgressBar percent={memberPct} label={`Membres : ${data.usage.members} actif(s) + ${data.usage.pendingInvitations} invitation(s) / ${data.limits?.maxMembers}`} />
          <ProgressBar percent={storagePct} label={`Stockage : ${fmtBytes(data.usage.storageBytes)} / ${data.limits ? fmtBytes(data.limits.maxStorageMb * 1024 * 1024) : ''}`} />
          <ul className="text-sm text-slate-700">{Object.entries(data.plan?.features ?? {}).map(([k, on]) => <li key={k}>{on ? '✓' : '—'} {planFeatureLabel[k] ?? k}</li>)}</ul>
        </div>
      </Card>
    </div>
  );
}

interface AuditRow { id: string; action: string; objectType: string; actor: { name: string } | null; createdAt: string }
function AuditTab() {
  const { orgId, can } = useOrg();
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAsync(() => (can('audit.read') ? api.get<Paged<AuditRow>>(`/orgs/${orgId}/audit${toQuery({ action, page, pageSize: 25 })}`) : Promise.resolve(null)), `audit-${orgId}-${action}-${page}`);
  if (!can('audit.read')) return <Alert tone="info">Le journal d’audit est réservé aux administrateurs et responsables.</Alert>;
  if (loading) return <LoadingBlock />;
  if (error || !data) return <ErrorState error={error} retry={reload} />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Journal en ajout seul : les événements ne peuvent être ni modifiés ni supprimés depuis l’application.</p>
      <div className="max-w-xs"><SelectField label="Type d’action" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
        <option value="">Toutes</option>{['handover', 'item', 'knowledge', 'member', 'invitation', 'attachment', 'report', 'org'].map((k) => <option key={k} value={k}>{k}</option>)}
      </SelectField></div>
      <DataTable caption="Journal d’audit" head={['Date', 'Acteur', 'Action', 'Objet']}>
        {data.items.map((a) => (
          <tr key={a.id}><td className="whitespace-nowrap px-4 py-2 text-slate-600">{fmtDateTime(a.createdAt)}</td><td className="px-4 py-2">{a.actor?.name ?? 'Système'}</td><td className="px-4 py-2">{auditActionLabel[a.action] ?? a.action}</td><td className="px-4 py-2 text-slate-600">{a.objectType}</td></tr>
        ))}
      </DataTable>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
    </div>
  );
}

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('general');
  const tabs: [Tab, string][] = [['general', 'Général'], ['categories', 'Catégories'], ['templates', 'Modèles'], ['plan', 'Abonnement'], ['audit', 'Journal d’audit']];
  return (
    <>
      <PageHeader title="Paramètres" description="Configuration de l’organisation, catégories, modèles de transmission, abonnement de démonstration et journal d’audit." />
      <div role="tablist" aria-label="Sections des paramètres" className="mb-6 flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === key ? 'border-accent-600 text-accent-700' : 'border-transparent text-slate-600 hover:text-navy-800'}`}>{label}</button>)}
      </div>
      <div role="tabpanel">
        {tab === 'general' && <GeneralTab />}
        {tab === 'categories' && <CategoriesTab />}
        {tab === 'templates' && <TemplatesTab />}
        {tab === 'plan' && <PlanTab />}
        {tab === 'audit' && <AuditTab />}
      </div>
    </>
  );
}
