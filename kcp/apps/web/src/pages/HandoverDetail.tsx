import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useOrg } from '../components/layout/OrgLayout';
import { Alert, Badge, Button, Card, CheckboxField, ConfirmDialog, Dialog, ErrorState, HandoverStatusBadge, ItemStatusBadge, LoadingBlock, PageHeader, PriorityBadge, ProgressBar, SelectField, Stat, TextAreaField, TextField } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { fmtBytes, fmtDate, fmtDateTime, toInputDate } from '../lib/format';
import { useAction, useAsync } from '../lib/hooks';
import type { HandoverDetail, ItemDetail, ItemRow, KnowledgeEntry, Member, Paged } from '../lib/types';
import { commentKindLabel, itemStatusLabel, participantRoleLabel, reasonLabel, transitionActionLabel, auditActionLabel } from '../i18n/fr';

/* ------------------------------------------------------------------ */
/* Item panel: the whole item workflow (submit, clarify, respond, validate) */
/* ------------------------------------------------------------------ */
function ItemPanel({ orgId, itemId, transmitters, onClose, onChanged }: {
  orgId: string; itemId: string; transmitters: { userId: string; name: string }[]; onClose: () => void; onChanged: () => void;
}) {
  const detail = useAsync(() => api.get<ItemDetail>(`/orgs/${orgId}/items/${itemId}`), `item-${itemId}`);
  const entries = useAsync(() => api.get<Paged<KnowledgeEntry>>(`/orgs/${orgId}/knowledge?pageSize=100&sort=title&order=asc`), `item-entries-${orgId}`);
  const [content, setContent] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [newComment, setNewComment] = useState('');
  const [structure, setStructure] = useState<{ assigneeId: string; dueDate: string; isMandatory: boolean } | null>(null);
  const act = useAction();
  const save = useAction();
  const comment = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState(false);

  const item = detail.data;
  const refresh = () => { detail.reload(); onChanged(); };

  if (!item) {
    return (
      <Dialog open onClose={onClose} title="Élément" wide>
        {detail.loading ? <LoadingBlock /> : <ErrorState error={detail.error} retry={detail.reload} />}
      </Dialog>
    );
  }
  const draft = content ?? item.content ?? '';
  const struct = structure ?? { assigneeId: item.assignee?.id ?? '', dueDate: toInputDate(item.dueDate), isMandatory: item.isMandatory };
  const base = `/orgs/${orgId}/items/${item.id}`;

  const transition = (to: string, commentRequired: boolean, reasonRequired: boolean) => {
    if ((commentRequired || reasonRequired) && message.trim().length < 3) {
      act.setError(reasonRequired ? 'Indiquez le motif du blocage.' : 'Un commentaire est obligatoire pour demander une clarification.');
      return;
    }
    void act.run(async () => {
      await api.post(`${base}/transition`, { to, ...(reasonRequired ? { blockedReason: message } : message.trim() ? { comment: message } : {}) });
      setMessage('');
      refresh();
    });
  };
  const saveContent = () => void save.run(async () => { await api.patch(`${base}`, { content: draft }); setSaved(true); setContent(null); refresh(); });
  const saveStructure = () => void save.run(async () => {
    await api.patch(`${base}`, { assigneeId: struct.assigneeId || null, dueDate: struct.dueDate ? new Date(struct.dueDate).toISOString() : null, isMandatory: struct.isMandatory });
    setStructure(null); refresh();
  });
  const link = (value: string) => void save.run(async () => { await api.patch(`${base}`, { knowledgeEntryId: value || null }); refresh(); });
  const upload = (file: File | undefined) => {
    if (!file) return;
    void save.run(async () => {
      const form = new FormData();
      form.append('itemId', item.id);
      form.append('file', file);
      await api.upload(`/orgs/${orgId}/attachments`, form);
      if (fileRef.current) fileRef.current.value = '';
      refresh();
    });
  };

  return (
    <Dialog open onClose={onClose} title={item.title} wide>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <ItemStatusBadge status={item.status} />
          {item.isMandatory ? <Badge tone="slate">Obligatoire</Badge> : <Badge tone="slate">Facultatif</Badge>}
          <Badge tone="slate">{item.category}</Badge>
          {item.overdue && <Badge tone="red">En retard</Badge>}
          <span className="text-xs text-slate-500">Assigné à {item.assignee?.name ?? '—'} · échéance {fmtDate(item.dueDate)}</span>
        </div>
        {item.description && <p className="whitespace-pre-wrap text-sm text-slate-700">{item.description}</p>}
        {item.status === 'BLOCKED' && item.blockedReason && <Alert tone="warning" title="Élément bloqué">{item.blockedReason}</Alert>}
        {(save.error || act.error) && <Alert tone="error">{save.error ?? act.error}</Alert>}

        <section aria-labelledby="content-title">
          <h3 id="content-title" className="mb-2 text-sm font-semibold text-navy-800">Information transmise</h3>
          {item.canEditContent ? (
            <>
              <TextAreaField label="Contenu" rows={8} value={draft} onChange={(e) => { setContent(e.target.value); setSaved(false); }} hint="Ne saisissez ni mot de passe ni clé API : indiquez qui détient l’accès." />
              <div className="mt-2 flex items-center gap-3"><Button variant="secondary" small loading={save.busy} onClick={saveContent}>Enregistrer le contenu</Button>{saved && <span className="text-xs text-emerald-700">Enregistré</span>}</div>
            </>
          ) : (
            <p className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm text-slate-800">{item.content || <span className="text-slate-500">Aucun contenu transmis pour l’instant.</span>}</p>
          )}
        </section>

        <section aria-labelledby="links-title" className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 id="links-title" className="mb-2 text-sm font-semibold text-navy-800">Fiche de connaissance liée</h3>
            {item.canEditContent ? (
              <SelectField label="Fiche" value={item.knowledgeEntry?.id ?? ''} onChange={(e) => link(e.target.value)}>
                <option value="">Aucune</option>
                {entries.data?.items.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
              </SelectField>
            ) : item.knowledgeEntry ? (
              <Link className="text-sm text-accent-700 underline" to={`/app/o/${orgId}/connaissances/${item.knowledgeEntry.id}`}>{item.knowledgeEntry.title}</Link>
            ) : <p className="text-sm text-slate-600">Aucune.</p>}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-navy-800">Pièces jointes ({item.attachments.length})</h3>
            <ul className="space-y-1 text-sm">
              {item.attachments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2">
                  <a className="truncate text-accent-700 underline" href={`/api/v1/orgs/${orgId}/attachments/${a.id}/download`}>{a.originalName}</a>
                  <span className="shrink-0 text-xs text-slate-500">{fmtBytes(a.sizeBytes)}</span>
                  {item.canEditContent && a.canDelete && <button type="button" className="shrink-0 text-xs text-red-700 underline" onClick={() => void save.run(async () => { await api.del(`/orgs/${orgId}/attachments/${a.id}`); refresh(); })}>Supprimer</button>}
                </li>
              ))}
            </ul>
            {item.canEditContent && <input ref={fileRef} aria-label="Ajouter une pièce jointe" type="file" onChange={(e) => upload(e.target.files?.[0])} className="mt-2 block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1.5" />}
          </div>
        </section>

        {item.canEditStructure && (
          <section aria-labelledby="struct-title" className="rounded-md border border-slate-200 p-4">
            <h3 id="struct-title" className="mb-3 text-sm font-semibold text-navy-800">Responsable et échéance</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <SelectField label="Assigné à" value={struct.assigneeId} onChange={(e) => setStructure({ ...struct, assigneeId: e.target.value })}>
                <option value="">Personne</option>{transmitters.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}
              </SelectField>
              <TextField label="Échéance" type="date" value={struct.dueDate} onChange={(e) => setStructure({ ...struct, dueDate: e.target.value })} />
              <div className="flex items-end pb-2"><CheckboxField label="Obligatoire" checked={struct.isMandatory} onChange={(e) => setStructure({ ...struct, isMandatory: e.target.checked })} /></div>
            </div>
            <div className="mt-3"><Button variant="secondary" small loading={save.busy} onClick={saveStructure}>Enregistrer</Button></div>
          </section>
        )}

        <section aria-labelledby="actions-title" className="rounded-md bg-slate-50 p-4">
          <h3 id="actions-title" className="mb-2 text-sm font-semibold text-navy-800">Actions possibles</h3>
          {item.allowedTransitions.length === 0 ? (
            <p className="text-sm text-slate-600">{item.status === 'VALIDATED' ? 'Cet élément est validé : il est verrouillé.' : 'Aucune action n’est disponible pour vous sur cet élément dans son état actuel.'}</p>
          ) : (
            <>
              <TextAreaField label="Message (obligatoire pour une clarification ou un blocage)" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
              <div className="mt-3 flex flex-wrap gap-2">
                {item.allowedTransitions.map((t) => (
                  <Button key={t.to} variant={t.to === 'VALIDATED' ? 'primary' : t.to === 'BLOCKED' ? 'danger' : 'secondary'} small loading={act.busy} onClick={() => transition(t.to, t.commentRequired, t.reasonRequired)}>
                    {t.to === 'SUBMITTED' && item.status === 'NEEDS_CLARIFICATION' ? 'Répondre et resoumettre' : (transitionActionLabel[t.to] ?? itemStatusLabel[t.to])}
                  </Button>
                ))}
              </div>
              {item.allowedTransitions.some((t) => t.to === 'VALIDATED') && <p className="mt-3 text-xs text-slate-500">« Valider » signifie que vous confirmez avoir reçu et compris l’information.</p>}
            </>
          )}
        </section>

        <section aria-labelledby="comments-title">
          <h3 id="comments-title" className="mb-2 text-sm font-semibold text-navy-800">Échanges ({item.comments.length})</h3>
          {item.comments.length === 0 ? <p className="text-sm text-slate-600">Aucun échange.</p> : (
            <ul className="space-y-3">
              {item.comments.map((c) => (
                <li key={c.id} className={`rounded-md border p-3 text-sm ${c.kind === 'CLARIFICATION_REQUEST' ? 'border-amber-200 bg-amber-50' : c.kind === 'RESPONSE' ? 'border-sky-200 bg-sky-50' : 'border-slate-200'}`}>
                  <p className="text-xs text-slate-500"><strong className="text-slate-700">{c.author.name}</strong> · {commentKindLabel[c.kind]} · {fmtDateTime(c.createdAt)}</p>
                  <p className="mt-1 whitespace-pre-wrap">{c.body}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3">
            {comment.error && <div className="mb-2"><Alert tone="error">{comment.error}</Alert></div>}
            <TextAreaField label="Ajouter un commentaire" rows={2} value={newComment} onChange={(e) => setNewComment(e.target.value)} />
            <div className="mt-2"><Button variant="secondary" small loading={comment.busy} disabled={!newComment.trim()} onClick={() => void comment.run(async () => { await api.post(`${base}/comments`, { body: newComment }); setNewComment(''); refresh(); })}>Publier</Button></div>
          </div>
        </section>

        <section aria-labelledby="events-title">
          <h3 id="events-title" className="mb-2 text-sm font-semibold text-navy-800">Historique du statut</h3>
          {item.events.length === 0 ? <p className="text-sm text-slate-600">Aucun changement de statut.</p> : (
            <ol className="space-y-1 text-sm text-slate-700">
              {item.events.map((e) => <li key={e.id}>{fmtDateTime(e.createdAt)} — <strong>{e.actor.name}</strong> : {e.from ? `${itemStatusLabel[e.from]} → ` : ''}{itemStatusLabel[e.to]}</li>)}
            </ol>
          )}
        </section>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
interface HistoryRow { at: string; scope: 'item' | 'handover'; actor: string | null; itemTitle: string | null; from: string | null; to: string | null; comment: string | null; action: string }
interface CompleteBlock { count: number; items: { id: string; title: string; status: string }[] }

export function HandoverDetailPage() {
  const { orgId } = useOrg();
  const { id = '' } = useParams();
  const base = `/orgs/${orgId}/handovers/${id}`;
  const detail = useAsync(() => api.get<HandoverDetail>(base), `hd-${id}`);
  const items = useAsync(() => api.get<{ items: ItemRow[] }>(`${base}/items`), `hi-${id}`);
  const [tab, setTab] = useState<'checklist' | 'participants' | 'history'>('checklist');
  const history = useAsync(() => (tab === 'history' ? api.get<{ items: HistoryRow[] }>(`${base}/history`) : Promise.resolve({ items: [] as HistoryRow[] })), `hh-${id}-${tab}`);
  const members = useAsync(() => api.get<{ items: Member[] }>(`/orgs/${orgId}/members`), `members-${orgId}`);
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [block, setBlock] = useState<CompleteBlock | null>(null);
  const [reason, setReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [newItem, setNewItem] = useState({ title: '', category: '', description: '', isMandatory: true, assigneeId: '', dueDate: '' });
  const [newPart, setNewPart] = useState({ userId: '', role: 'SUCCESSOR' });
  const [removeId, setRemoveId] = useState<string | null>(null);
  const flow = useAction();
  const add = useAction();
  const part = useAction();
  const reloadAll = () => { detail.reload(); items.reload(); };

  if (detail.loading || items.loading) return <LoadingBlock />;
  if (detail.error || !detail.data) return <ErrorState error={detail.error} retry={detail.reload} />;
  const h = detail.data;
  const a = h.allowedActions;
  const list = items.data?.items ?? [];
  const transmitters = h.participants.filter((p) => p.role === 'TRANSMITTER');
  const categories = [...new Set(list.map((i) => i.category))];

  const post = (path: string, after?: () => void) => void flow.run(async () => { await api.post(`${base}/${path}`); reloadAll(); after?.(); });
  const tryComplete = async (withException: boolean) => {
    await flow.run(async () => {
      try {
        await api.post(`${base}/complete`, withException ? { exception: { reason } } : {});
        setCompleteOpen(false); setBlock(null); setReason(''); reloadAll();
      } catch (err) {
        if (err instanceof ApiError && err.code === 'MANDATORY_ITEMS_NOT_VALIDATED') {
          const d = err.details as { unvalidatedMandatory: number; items: CompleteBlock['items'] };
          setBlock({ count: d.unvalidatedMandatory, items: d.items });
        } else throw err;
      }
    });
  };

  const grouped = list.reduce<Record<string, ItemRow[]>>((acc, i) => { (acc[i.category] ??= []).push(i); return acc; }, {});
  const p = h.progress;

  return (
    <>
      <PageHeader
        title={h.title}
        description={`${reasonLabel[h.reason]} · échéance ${fmtDate(h.deadline)}${h.template ? ` · modèle « ${h.template.name} »` : ''}`}
        actions={<>
          {a.start && <Button loading={flow.busy} onClick={() => post('start')}>Démarrer la transmission</Button>}
          {a.submitReview && <Button variant="secondary" loading={flow.busy} onClick={() => post('submit-review')}>Demander la revue finale</Button>}
          {a.reopen && <Button variant="secondary" loading={flow.busy} onClick={() => post('reopen')}>Rouvrir</Button>}
          {a.complete && <Button onClick={() => { setBlock(null); setReason(''); setCompleteOpen(true); }}>Clôturer</Button>}
          {a.cancel && <Button variant="danger" onClick={() => setCancelOpen(true)}>Annuler</Button>}
          <Link to={`/app/o/${orgId}/rapports/${h.id}`} className="inline-flex items-center rounded-md px-4 py-2 text-sm font-medium text-navy-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">Rapport</Link>
        </>}
      />
      {flow.error && <div className="mb-4"><Alert tone="error">{flow.error}</Alert></div>}
      <div className="mb-4 flex flex-wrap items-center gap-2"><HandoverStatusBadge status={h.status} /><PriorityBadge priority={h.priority} />{h.cancelReason && <span className="text-sm text-slate-600">Motif d’annulation : {h.cancelReason}</span>}</div>
      {h.description && <p className="mb-6 max-w-3xl whitespace-pre-wrap text-sm text-slate-700">{h.description}</p>}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-4"><ProgressBar percent={p.percent} label={`Avancement : ${p.validated} élément(s) validé(s) sur ${p.total} (${p.percent} %) — obligatoires : ${p.mandatoryValidated}/${p.mandatoryTotal}`} /></div>
        <Stat label="À transmettre" value={p.toTransmit + p.inProgress} />
        <Stat label="Soumis (à relire)" value={p.submitted} />
        <Stat label="Clarifications" value={p.needsClarification} tone={p.needsClarification > 0 ? 'warn' : undefined} />
        <Stat label="Bloqués" value={p.blocked} tone={p.blocked > 0 ? 'warn' : undefined} />
      </div>

      {h.exceptions.length > 0 && (
        <div className="mb-6"><Alert tone="warning" title="Clôture avec exception justifiée">{h.exceptions.map((e) => <p key={e.id} className="mt-1">« {e.reason} » — {e.recordedBy.name}, {fmtDateTime(e.createdAt)}</p>)}</Alert></div>
      )}

      <div role="tablist" aria-label="Sections de la transmission" className="mb-4 flex gap-1 border-b border-slate-200">
        {([['checklist', `Checklist (${list.length})`], ['participants', `Participants (${h.participants.length})`], ['history', 'Historique']] as const).map(([key, label]) => (
          <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === key ? 'border-accent-600 text-accent-700' : 'border-transparent text-slate-600 hover:text-navy-800'}`}>{label}</button>
        ))}
      </div>

      {tab === 'checklist' && (
        <div role="tabpanel">
          {a.addItem && <div className="mb-4 flex justify-end"><Button variant="secondary" onClick={() => setAddOpen(true)}>Ajouter un élément</Button></div>}
          {list.length === 0 ? <Alert tone="info">Aucun élément. Ajoutez ce qui doit être transmis avant de démarrer la transmission.</Alert> : (
            <div className="space-y-6">
              {Object.entries(grouped).map(([category, rows]) => (
                <Card key={category} title={category} className="overflow-hidden">
                  <ul className="-m-5 divide-y divide-slate-100">
                    {rows.map((i) => (
                      <li key={i.id}>
                        <button type="button" onClick={() => setOpenItem(i.id)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left hover:bg-slate-50">
                          <ItemStatusBadge status={i.status} />
                          <span className="min-w-0 flex-1 text-sm font-medium text-navy-900">{i.title}{!i.isMandatory && <span className="ml-2 text-xs font-normal text-slate-500">(facultatif)</span>}</span>
                          <span className="text-xs text-slate-500">{i.assignee?.name ?? 'Non assigné'}</span>
                          <span className={`text-xs ${i.overdue ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{i.overdue ? 'En retard · ' : ''}{fmtDate(i.dueDate)}</span>
                          {(i.attachmentCount > 0 || i.commentCount > 0) && <span className="text-xs text-slate-500">{i.attachmentCount} fichier(s) · {i.commentCount} message(s)</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'participants' && (
        <div role="tabpanel" className="space-y-4">
          {part.error && <Alert tone="error">{part.error}</Alert>}
          <Card>
            <ul className="divide-y divide-slate-100">
              {h.participants.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span><strong>{x.name}</strong> <span className="text-slate-500">· {x.email}</span></span>
                  <span className="flex items-center gap-3"><Badge tone={x.role === 'TRANSMITTER' ? 'blue' : x.role === 'SUCCESSOR' ? 'teal' : 'slate'}>{participantRoleLabel[x.role]}</Badge>{a.manageParticipants && <button type="button" onClick={() => setRemoveId(x.id)} className="text-xs text-red-700 underline">Retirer</button>}</span>
                </li>
              ))}
            </ul>
          </Card>
          {a.manageParticipants && (
            <Card title="Ajouter un participant">
              <div className="grid gap-3 sm:grid-cols-3">
                <SelectField label="Membre" value={newPart.userId} onChange={(e) => setNewPart({ ...newPart, userId: e.target.value })}>
                  <option value="">Choisir…</option>{members.data?.items.filter((m) => m.status === 'ACTIVE').map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                </SelectField>
                <SelectField label="Rôle" value={newPart.role} onChange={(e) => setNewPart({ ...newPart, role: e.target.value })}>
                  {Object.entries(participantRoleLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectField>
                <div className="flex items-end"><Button loading={part.busy} disabled={!newPart.userId} onClick={() => void part.run(async () => { await api.post(`${base}/participants`, newPart); setNewPart({ ...newPart, userId: '' }); reloadAll(); })}>Ajouter</Button></div>
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div role="tabpanel">
          {history.loading ? <LoadingBlock /> : (history.data?.items.length ?? 0) === 0 ? <Alert tone="info">Aucun événement enregistré.</Alert> : (
            <Card>
              <ol className="space-y-3">
                {history.data?.items.map((e, idx) => (
                  <li key={idx} className="text-sm">
                    <span className="text-xs text-slate-500">{fmtDateTime(e.at)} · {e.actor ?? 'Système'}</span>
                    <p>{e.scope === 'item' ? <>« {e.itemTitle} » : {e.from ? `${itemStatusLabel[e.from]} → ` : ''}<strong>{e.to ? itemStatusLabel[e.to] : ''}</strong>{e.comment ? <span className="text-slate-600"> — {e.comment}</span> : null}</> : <strong>{auditActionLabel[e.action] ?? e.action}</strong>}</p>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      )}

      {openItem && <ItemPanel orgId={orgId} itemId={openItem} transmitters={transmitters} onClose={() => setOpenItem(null)} onChanged={reloadAll} />}

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Ajouter un élément" footer={<><Button variant="secondary" onClick={() => setAddOpen(false)}>Annuler</Button><Button loading={add.busy} disabled={newItem.title.trim().length < 3 || !newItem.category.trim()} onClick={() => void add.run(async () => {
        await api.post(`${base}/items`, { title: newItem.title, category: newItem.category, description: newItem.description || undefined, isMandatory: newItem.isMandatory, assigneeId: newItem.assigneeId || undefined, dueDate: newItem.dueDate ? new Date(newItem.dueDate).toISOString() : undefined });
        setNewItem({ title: '', category: '', description: '', isMandatory: true, assigneeId: '', dueDate: '' }); setAddOpen(false); reloadAll();
      })}>Ajouter</Button></>}>
        <div className="space-y-4">
          {add.error && <Alert tone="error">{add.error}</Alert>}
          <TextField label="Titre" required value={newItem.title} onChange={(e) => setNewItem({ ...newItem, title: e.target.value })} />
          <TextField label="Catégorie" required list="item-categories" value={newItem.category} onChange={(e) => setNewItem({ ...newItem, category: e.target.value })} />
          <datalist id="item-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          <TextAreaField label="Description" rows={3} value={newItem.description} onChange={(e) => setNewItem({ ...newItem, description: e.target.value })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Assigné à" value={newItem.assigneeId} onChange={(e) => setNewItem({ ...newItem, assigneeId: e.target.value })}><option value="">Non assigné</option>{transmitters.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}</SelectField>
            <TextField label="Échéance" type="date" value={newItem.dueDate} onChange={(e) => setNewItem({ ...newItem, dueDate: e.target.value })} />
          </div>
          <CheckboxField label="Élément obligatoire" checked={newItem.isMandatory} onChange={(e) => setNewItem({ ...newItem, isMandatory: e.target.checked })} />
        </div>
      </Dialog>

      <Dialog open={completeOpen} onClose={() => setCompleteOpen(false)} title="Clôturer la transmission" footer={<><Button variant="secondary" onClick={() => setCompleteOpen(false)}>Annuler</Button>{block ? <Button variant="danger" loading={flow.busy} disabled={reason.trim().length < 20} onClick={() => void tryComplete(true)}>Clôturer avec exception</Button> : <Button loading={flow.busy} onClick={() => void tryComplete(false)}>Clôturer</Button>}</>}>
        {!block ? <p className="text-sm text-slate-700">La transmission sera marquée comme terminée et le rapport final sera disponible. Cette action est définitive.</p> : (
          <div className="space-y-4">
            <Alert tone="warning" title={`${block.count} élément(s) obligatoire(s) non validé(s)`}>
              <ul className="mt-1 list-disc pl-5">{block.items.map((i) => <li key={i.id}>{i.title} — {itemStatusLabel[i.status]}</li>)}</ul>
            </Alert>
            <p className="text-sm text-slate-700">Un responsable ou superviseur peut clôturer malgré tout en enregistrant une exception justifiée. Elle figurera dans le rapport final et le journal d’audit.</p>
            <TextAreaField label="Justification de l’exception" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} hint="20 caractères minimum." />
          </div>
        )}
      </Dialog>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Annuler la transmission" footer={<><Button variant="secondary" onClick={() => setCancelOpen(false)}>Retour</Button><Button variant="danger" loading={flow.busy} onClick={() => void flow.run(async () => { await api.post(`${base}/cancel`, { reason: cancelReason || undefined }); setCancelOpen(false); reloadAll(); })}>Annuler la transmission</Button></>}>
        <TextAreaField label="Motif (facultatif)" rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} hint="L’annulation est définitive ; l’historique est conservé." />
      </Dialog>

      <ConfirmDialog open={removeId !== null} onClose={() => setRemoveId(null)} busy={part.busy} danger title="Retirer ce participant ?" confirmLabel="Retirer" message="Le participant n’aura plus accès à cette transmission."
        onConfirm={() => void part.run(async () => { await api.del(`${base}/participants/${removeId}`); setRemoveId(null); reloadAll(); })} />
    </>
  );
}

