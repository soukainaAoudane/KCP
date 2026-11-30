import { ALLOWED_EXTENSIONS_LABEL, KNOWLEDGE_VISIBILITIES, PRIORITIES, detectSecrets } from '@kcp/shared';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useOrg } from '../components/layout/OrgLayout';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, LinkButton, LoadingBlock, PageHeader, Pagination, PriorityBadge, SelectField, TextAreaField, TextField } from '../components/ui';
import { api, toQuery } from '../lib/api';
import { fmtBytes, fmtDate, fmtDateTime } from '../lib/format';
import { useAction, useAsync } from '../lib/hooks';
import type { AttachmentInfo, Category, KnowledgeEntry, Member, Paged } from '../lib/types';
import { priorityLabel, visibilityLabel } from '../i18n/fr';

export function KnowledgeListPage() {
  const { orgId, can } = useOrg();
  const base = `/app/o/${orgId}`;
  const [filters, setFilters] = useState({ q: '', categoryId: '', priority: '', archived: false, sort: 'updatedAt', order: 'desc' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const categories = useAsync(() => api.get<{ items: Category[] }>(`/orgs/${orgId}/categories`), `cats-${orgId}`);
  const list = useAsync(
    () => api.get<Paged<KnowledgeEntry>>(`/orgs/${orgId}/knowledge${toQuery({ ...applied, archived: applied.archived ? 'true' : 'false', page, pageSize: 15 })}`),
    `kn-${orgId}-${JSON.stringify(applied)}-${page}`,
  );
  const submit = (event: FormEvent) => { event.preventDefault(); setPage(1); setApplied(filters); };

  return (
    <>
      <PageHeader
        title="Bibliothèque de connaissances"
        description="Procédures, projets, contacts, outils, tâches récurrentes, documents et leçons apprises."
        actions={can('knowledge.write') ? <LinkButton to={`${base}/connaissances/nouveau`}>Nouvelle fiche</LinkButton> : undefined}
      />
      <form onSubmit={submit} className="mb-5 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6" role="search">
        <div className="lg:col-span-2"><TextField label="Rechercher" type="search" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Titre, contenu, étiquette…" /></div>
        <SelectField label="Catégorie" value={filters.categoryId} onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}>
          <option value="">Toutes</option>
          {categories.data?.items.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <SelectField label="Priorité" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
          <option value="">Toutes</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
        </SelectField>
        <SelectField label="Tri" value={`${filters.sort}:${filters.order}`} onChange={(e) => { const [sort, order] = e.target.value.split(':'); setFilters({ ...filters, sort: sort ?? 'updatedAt', order: order ?? 'desc' }); }}>
          <option value="updatedAt:desc">Modifiées récemment</option>
          <option value="createdAt:desc">Créées récemment</option>
          <option value="title:asc">Titre (A→Z)</option>
          <option value="priority:desc">Priorité (haute d’abord)</option>
        </SelectField>
        <div className="flex items-end gap-3">
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={filters.archived} onChange={(e) => setFilters({ ...filters, archived: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-accent-600" />Archivées</label>
          <Button type="submit" className="mb-0.5">Filtrer</Button>
        </div>
      </form>
      {list.loading ? <LoadingBlock /> : list.error || !list.data ? <ErrorState error={list.error} retry={list.reload} /> : list.data.items.length === 0 ? (
        <EmptyState
          title="Aucune fiche trouvée"
          description={applied.q || applied.categoryId || applied.priority ? 'Modifiez vos filtres pour élargir la recherche.' : 'Commencez par documenter une procédure, un contact ou un projet important.'}
          action={can('knowledge.write') ? <LinkButton to={`${base}/connaissances/nouveau`}>Créer une fiche</LinkButton> : undefined}
        />
      ) : (
        <>
          <DataTable caption="Fiches de connaissance" head={['Titre', 'Catégorie', 'Priorité', 'Propriétaire', 'Modifiée', 'Pièces jointes']}>
            {list.data.items.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="px-4 py-3"><Link className="font-medium text-navy-800 hover:underline" to={`${base}/connaissances/${e.id}`}>{e.title}</Link>{e.visibility !== 'ORGANIZATION' && <span className="ml-2"><Badge tone="amber">{e.visibility === 'RESTRICTED' ? 'Restreinte' : 'Transmission'}</Badge></span>}</td>
                <td className="px-4 py-3 text-slate-600">{e.category.name}</td>
                <td className="px-4 py-3"><PriorityBadge priority={e.priority} /></td>
                <td className="px-4 py-3 text-slate-600">{e.owner.name}</td>
                <td className="px-4 py-3 text-slate-600">{fmtDate(e.updatedAt)}</td>
                <td className="px-4 py-3 text-slate-600">{e.attachmentCount}</td>
              </tr>
            ))}
          </DataTable>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onChange={setPage} />
        </>
      )}
    </>
  );
}

interface FormValue { title: string; description: string; categoryId: string; priority: string; ownerId: string; tags: string; visibility: string; changeSummary: string }

function KnowledgeForm({ initial, categories, members, busy, error, submitLabel, onSubmit, isEdit }: {
  initial: FormValue; categories: Category[]; members: Member[]; busy: boolean; error: string | null; submitLabel: string; isEdit: boolean; onSubmit: (v: FormValue) => void;
}) {
  const [v, setV] = useState(initial);
  const secrets = detectSecrets(v.title, v.description);
  const set = (key: keyof FormValue) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(v); }} className="space-y-4" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <Alert tone="info">Ne stockez jamais de mots de passe, clés API ou jetons dans une fiche : indiquez plutôt qui détient l’accès et comment le demander.</Alert>
      {secrets.length > 0 && <Alert tone="warning" title="Informations sensibles possibles">Votre texte semble contenir : {secrets.join(', ')}. Retirez-les avant d’enregistrer.</Alert>}
      <TextField label="Titre" required value={v.title} onChange={set('title')} />
      <TextAreaField label="Description" rows={9} value={v.description} onChange={set('description')} hint="Texte brut. Décrivez le contexte, les étapes, les pièges connus et les personnes à contacter." />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Catégorie" required value={v.categoryId} onChange={set('categoryId')}>
          <option value="">Choisir…</option>
          {categories.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <SelectField label="Priorité" value={v.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}</SelectField>
        <SelectField label="Propriétaire" value={v.ownerId} onChange={set('ownerId')}>{members.filter((m) => m.status === 'ACTIVE').map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</SelectField>
        <SelectField label="Visibilité" value={v.visibility} onChange={set('visibility')}>{KNOWLEDGE_VISIBILITIES.map((x) => <option key={x} value={x}>{visibilityLabel[x]}</option>)}</SelectField>
      </div>
      <TextField label="Étiquettes" value={v.tags} onChange={set('tags')} hint="Séparées par des virgules (10 maximum)." />
      {isEdit && <TextField label="Résumé de la modification" value={v.changeSummary} onChange={set('changeSummary')} hint="Conservé dans l’historique des versions." />}
      <Button type="submit" loading={busy}>{submitLabel}</Button>
    </form>
  );
}

const parseTags = (text: string): string[] => text.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);

export function KnowledgeCreatePage() {
  const { orgId } = useOrg();
  const navigate = useNavigate();
  const cats = useAsync(() => api.get<{ items: Category[] }>(`/orgs/${orgId}/categories`), `cats-${orgId}`);
  const members = useAsync(() => api.get<{ items: Member[] }>(`/orgs/${orgId}/members`), `members-${orgId}`);
  const me = useAsync(() => api.get<{ user: { id: string } }>('/auth/me'), 'me-id');
  const { run, busy, error } = useAction();
  if (cats.loading || members.loading || me.loading) return <LoadingBlock />;
  if (cats.error || members.error || !cats.data || !members.data) return <ErrorState error={cats.error ?? members.error} retry={cats.reload} />;
  return (
    <>
      <PageHeader title="Nouvelle fiche" />
      <Card className="max-w-3xl">
        <KnowledgeForm
          isEdit={false} busy={busy} error={error} submitLabel="Créer la fiche" categories={cats.data.items} members={members.data.items}
          initial={{ title: '', description: '', categoryId: '', priority: 'MEDIUM', ownerId: me.data?.user.id ?? '', tags: '', visibility: 'ORGANIZATION', changeSummary: '' }}
          onSubmit={(v) => void run(async () => {
            const created = await api.post<KnowledgeEntry>(`/orgs/${orgId}/knowledge`, { title: v.title, description: v.description, categoryId: v.categoryId, priority: v.priority, ownerId: v.ownerId || undefined, tags: parseTags(v.tags), visibility: v.visibility });
            navigate(`/app/o/${orgId}/connaissances/${created.id}`);
          })}
        />
      </Card>
    </>
  );
}

interface Revision { id: string; version: number; title: string; description: string; changeSummary: string | null; changedBy: { name: string }; createdAt: string }

export function KnowledgeDetailPage() {
  const { orgId, can } = useOrg();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const entry = useAsync(() => api.get<KnowledgeEntry>(`/orgs/${orgId}/knowledge/${id}`), `kn-${id}`);
  const cats = useAsync(() => api.get<{ items: Category[] }>(`/orgs/${orgId}/categories`), `cats-${orgId}`);
  const members = useAsync(() => api.get<{ items: Member[] }>(`/orgs/${orgId}/members`), `members-${orgId}`);
  const [editing, setEditing] = useState(false);
  const [showRevisions, setShowRevisions] = useState(false);
  const revisions = useAsync(() => (showRevisions ? api.get<{ items: Revision[] }>(`/orgs/${orgId}/knowledge/${id}/revisions`) : Promise.resolve({ items: [] as Revision[] })), `rev-${id}-${showRevisions}-${entry.data?.version ?? 0}`);
  const save = useAction();
  const archive = useAction();
  const upload = useAction();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (entry.loading) return <LoadingBlock />;
  if (entry.error || !entry.data) return <ErrorState error={entry.error} retry={entry.reload} />;
  const e = entry.data;
  const base = `/app/o/${orgId}`;

  const doUpload = (file: File | undefined) => {
    if (!file) return;
    void upload.run(async () => {
      const form = new FormData();
      form.append('entryId', e.id);
      form.append('file', file);
      await api.upload(`/orgs/${orgId}/attachments`, form);
      if (fileRef.current) fileRef.current.value = '';
      entry.reload();
    });
  };
  const removeAttachment = (a: AttachmentInfo) => void upload.run(async () => { await api.del(`/orgs/${orgId}/attachments/${a.id}`); entry.reload(); });

  return (
    <>
      <PageHeader
        title={e.title}
        description={`${e.category.name} · version ${e.version} · modifiée le ${fmtDateTime(e.updatedAt)}`}
        actions={<>
          {e.canEdit && !e.archived && !editing && <Button variant="secondary" onClick={() => setEditing(true)}>Modifier</Button>}
          {can('knowledge.archive') && <Button variant="secondary" onClick={() => setConfirmArchive(true)}>{e.archived ? 'Restaurer' : 'Archiver'}</Button>}
          <Link to={`${base}/connaissances`} className="self-center text-sm text-accent-700 underline">Retour à la liste</Link>
        </>}
      />
      {e.archived && <div className="mb-4"><Alert tone="warning">Cette fiche est archivée : elle n’apparaît plus dans la bibliothèque par défaut.</Alert></div>}
      {warnings.length > 0 && <div className="mb-4"><Alert tone="warning" title="Informations sensibles possibles">La fiche semble contenir : {warnings.join(', ')}.</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {editing && cats.data && members.data ? (
            <Card title="Modifier la fiche">
              <KnowledgeForm
                isEdit busy={save.busy} error={save.error} submitLabel="Enregistrer" categories={cats.data.items} members={members.data.items}
                initial={{ title: e.title, description: e.description, categoryId: e.category.id, priority: e.priority, ownerId: e.owner.id, tags: e.tags.join(', '), visibility: e.visibility, changeSummary: '' }}
                onSubmit={(v) => void save.run(async () => {
                  const res = await api.patch<KnowledgeEntry>(`/orgs/${orgId}/knowledge/${e.id}`, { title: v.title, description: v.description, categoryId: v.categoryId, priority: v.priority, ownerId: v.ownerId, tags: parseTags(v.tags), visibility: v.visibility, changeSummary: v.changeSummary || undefined });
                  setWarnings(res.warnings ?? []);
                  setEditing(false);
                  entry.reload();
                })}
              />
              <div className="mt-3"><Button variant="ghost" onClick={() => setEditing(false)}>Annuler</Button></div>
            </Card>
          ) : (
            <Card>
              <div className="mb-4 flex flex-wrap items-center gap-2"><PriorityBadge priority={e.priority} /><Badge>{visibilityLabel[e.visibility]}</Badge>{e.tags.map((t) => <Badge key={t} tone="teal">{t}</Badge>)}</div>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-800">{e.description || <span className="text-slate-500">Aucune description.</span>}</p>
              <p className="mt-6 text-xs text-slate-500">Propriétaire : {e.owner.name} · créée le {fmtDate(e.createdAt)}</p>
            </Card>
          )}
          <div className="mt-6">
            <Button variant="ghost" small onClick={() => setShowRevisions((v) => !v)}>{showRevisions ? 'Masquer' : 'Afficher'} l’historique des versions</Button>
            {showRevisions && (
              <Card className="mt-3">
                {revisions.loading ? <LoadingBlock /> : (revisions.data?.items.length ?? 0) === 0 ? <p className="text-sm text-slate-600">Aucune version antérieure : la fiche n’a pas été modifiée.</p> : (
                  <ul className="divide-y divide-slate-100">
                    {revisions.data?.items.map((r) => (
                      <li key={r.id} className="py-3 text-sm">
                        <p className="font-medium">Version {r.version} — {r.title}</p>
                        <p className="text-xs text-slate-500">Remplacée le {fmtDateTime(r.createdAt)} par {r.changedBy.name}{r.changeSummary ? ` · ${r.changeSummary}` : ''}</p>
                        <details className="mt-1"><summary className="cursor-pointer text-xs text-accent-700">Voir le contenu</summary><p className="mt-2 whitespace-pre-wrap text-slate-700">{r.description}</p></details>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </div>
        </div>
        <Card title={`Pièces jointes (${e.attachments?.length ?? 0})`}>
          {upload.error && <div className="mb-3"><Alert tone="error">{upload.error}</Alert></div>}
          {(e.attachments?.length ?? 0) === 0 ? <p className="text-sm text-slate-600">Aucune pièce jointe.</p> : (
            <ul className="space-y-2">
              {e.attachments?.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                  <a className="min-w-0 truncate text-accent-700 underline" href={`/api/v1/orgs/${orgId}/attachments/${a.id}/download`}>{a.originalName}</a>
                  <span className="shrink-0 text-xs text-slate-500">{fmtBytes(a.sizeBytes)}</span>
                  {e.canEdit && !e.archived && <button type="button" onClick={() => removeAttachment(a)} className="shrink-0 text-xs text-red-700 underline">Supprimer</button>}
                </li>
              ))}
            </ul>
          )}
          {e.canEdit && !e.archived && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <label htmlFor="file" className="mb-1 block text-sm font-medium text-navy-800">Ajouter un fichier</label>
              <input id="file" ref={fileRef} type="file" disabled={upload.busy} onChange={(ev) => doUpload(ev.target.files?.[0])} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium" />
              <p className="mt-1 text-xs text-slate-500">Types acceptés : {ALLOWED_EXTENSIONS_LABEL}. Fichiers privés, téléchargeables par les membres autorisés uniquement.</p>
            </div>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={confirmArchive} onClose={() => setConfirmArchive(false)} busy={archive.busy} danger={!e.archived}
        title={e.archived ? 'Restaurer la fiche ?' : 'Archiver la fiche ?'} confirmLabel={e.archived ? 'Restaurer' : 'Archiver'}
        message={e.archived ? 'La fiche réapparaîtra dans la bibliothèque.' : 'La fiche sera masquée de la bibliothèque mais conservée avec son historique.'}
        onConfirm={() => void archive.run(async () => { await api.post(`/orgs/${orgId}/knowledge/${e.id}/${e.archived ? 'restore' : 'archive'}`); setConfirmArchive(false); if (!e.archived) navigate(`${base}/connaissances`); else entry.reload(); })}
      />
    </>
  );
}
