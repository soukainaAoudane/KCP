import { ORG_ROLES, type OrgRole } from '@kcp/shared';
import { useState } from 'react';
import { useOrg } from '../components/layout/OrgLayout';
import { Alert, Badge, Button, CheckboxField, ConfirmDialog, DataTable, Dialog, EmptyState, ErrorState, LoadingBlock, PageHeader, SelectField, TextField, Card } from '../components/ui';
import { api } from '../lib/api';
import { fmtDate } from '../lib/format';
import { useAction, useAsync } from '../lib/hooks';
import type { Member } from '../lib/types';
import { roleLabel } from '../i18n/fr';

interface Invitation { id: string; email: string; roles: OrgRole[]; expiresAt: string }

function RoleChecklist({ value, onChange, allowAdmin }: { value: OrgRole[]; onChange: (v: OrgRole[]) => void; allowAdmin: boolean }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-navy-800">Rôles</legend>
      <div className="space-y-2">
        {ORG_ROLES.filter((r) => allowAdmin || r !== 'ORG_ADMIN').map((role) => (
          <CheckboxField key={role} label={roleLabel[role]} checked={value.includes(role)} onChange={(e) => onChange(e.target.checked ? [...value, role] : value.filter((r) => r !== role))} />
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">Un membre peut cumuler plusieurs rôles. Les droits sont vérifiés par le serveur à chaque action.</p>
    </fieldset>
  );
}

export function MembersPage() {
  const { orgId, org, can } = useOrg();
  const members = useAsync(() => api.get<{ items: Member[] }>(`/orgs/${orgId}/members`), `members-${orgId}`);
  const invitations = useAsync(() => (can('member.invite') ? api.get<{ items: Invitation[] }>(`/orgs/${orgId}/invitations`) : Promise.resolve({ items: [] as Invitation[] })), `inv-${orgId}`);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invite, setInvite] = useState<{ email: string; roles: OrgRole[] }>({ email: '', roles: ['COLLABORATOR'] });
  const [devLink, setDevLink] = useState<string | null>(null);
  const [editing, setEditing] = useState<Member | null>(null);
  const [edit, setEdit] = useState<{ roles: OrgRole[]; status: string }>({ roles: [], status: 'ACTIVE' });
  const [removing, setRemoving] = useState<Member | null>(null);
  const inviteAction = useAction();
  const editAction = useAction();
  const removeAction = useAction();
  const revoke = useAction();
  const isAdmin = org.myRoles.includes('ORG_ADMIN');

  if (members.loading) return <LoadingBlock />;
  if (members.error || !members.data) return <ErrorState error={members.error} retry={members.reload} />;

  return (
    <>
      <PageHeader title="Membres" description="Personnes de l’organisation, leurs rôles et les invitations en attente."
        actions={can('member.invite') ? <Button onClick={() => { setDevLink(null); setInviteOpen(true); }}>Inviter un membre</Button> : undefined} />
      {members.data.items.length === 0 ? <EmptyState title="Aucun membre" /> : (
        <DataTable caption="Membres de l’organisation" head={['Nom', 'Rôles', 'Statut', 'Depuis', '']}>
          {members.data.items.map((m) => (
            <tr key={m.id}>
              <td className="px-4 py-3"><p className="font-medium text-navy-900">{m.name}</p><p className="text-xs text-slate-500">{m.email}</p></td>
              <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{m.roles.map((r) => <Badge key={r} tone={r === 'ORG_ADMIN' ? 'blue' : 'slate'}>{roleLabel[r]}</Badge>)}</div></td>
              <td className="px-4 py-3">{m.status === 'ACTIVE' ? <Badge tone="green">Actif</Badge> : <Badge tone="red">Suspendu</Badge>}</td>
              <td className="px-4 py-3 text-slate-600">{fmtDate(m.joinedAt)}</td>
              <td className="px-4 py-3 text-right">
                {can('member.manage') && (
                  <span className="flex justify-end gap-3 text-sm">
                    <button type="button" className="text-accent-700 underline" onClick={() => { setEditing(m); setEdit({ roles: m.roles, status: m.status }); }}>Modifier</button>
                    <button type="button" className="text-red-700 underline" onClick={() => setRemoving(m)}>Retirer</button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      {can('member.invite') && (invitations.data?.items.length ?? 0) > 0 && (
        <div className="mt-8">
          <Card title="Invitations en attente">
            {revoke.error && <div className="mb-3"><Alert tone="error">{revoke.error}</Alert></div>}
            <ul className="divide-y divide-slate-100">
              {invitations.data?.items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span><strong>{i.email}</strong> <span className="text-slate-500">· {i.roles.map((r) => roleLabel[r]).join(', ')} · expire le {fmtDate(i.expiresAt)}</span></span>
                  <button type="button" className="text-xs text-red-700 underline" onClick={() => void revoke.run(async () => { await api.del(`/orgs/${orgId}/invitations/${i.id}`); invitations.reload(); })}>Révoquer</button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      <Dialog open={inviteOpen} onClose={() => setInviteOpen(false)} title="Inviter un membre"
        footer={devLink ? <Button onClick={() => setInviteOpen(false)}>Terminé</Button> : <><Button variant="secondary" onClick={() => setInviteOpen(false)}>Annuler</Button><Button loading={inviteAction.busy} disabled={invite.roles.length === 0 || !invite.email} onClick={() => void inviteAction.run(async () => {
          const res = await api.post<{ devInviteLink?: string }>(`/orgs/${orgId}/invitations`, invite);
          invitations.reload();
          if (res.devInviteLink) setDevLink(res.devInviteLink); else setInviteOpen(false);
          setInvite({ email: '', roles: ['COLLABORATOR'] });
        })}>Envoyer l’invitation</Button></>}>
        {devLink ? (
          <div className="space-y-3">
            <Alert tone="success" title="Invitation créée">Aucun service e-mail n’est configuré (mode développement local) : copiez ce lien et transmettez-le à la personne invitée. Il est valable 7 jours.</Alert>
            <input readOnly aria-label="Lien d’invitation" value={devLink} onFocus={(e) => e.currentTarget.select()} className="block w-full rounded-md border-slate-300 text-xs" />
            <Button variant="secondary" small onClick={() => void navigator.clipboard.writeText(devLink)}>Copier le lien</Button>
          </div>
        ) : (
          <div className="space-y-4">
            {inviteAction.error && <Alert tone="error">{inviteAction.error}</Alert>}
            <TextField label="Adresse e-mail" type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
            <RoleChecklist value={invite.roles} onChange={(roles) => setInvite({ ...invite, roles })} allowAdmin={isAdmin} />
          </div>
        )}
      </Dialog>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={`Modifier ${editing?.name ?? ''}`}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Annuler</Button><Button loading={editAction.busy} disabled={edit.roles.length === 0} onClick={() => void editAction.run(async () => { await api.patch(`/orgs/${orgId}/members/${editing?.id}`, edit); setEditing(null); members.reload(); })}>Enregistrer</Button></>}>
        <div className="space-y-4">
          {editAction.error && <Alert tone="error">{editAction.error}</Alert>}
          <RoleChecklist value={edit.roles} onChange={(roles) => setEdit({ ...edit, roles })} allowAdmin />
          <SelectField label="Statut" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
            <option value="ACTIVE">Actif</option><option value="SUSPENDED">Suspendu (accès coupé immédiatement)</option>
          </SelectField>
        </div>
      </Dialog>

      <ConfirmDialog open={removing !== null} onClose={() => setRemoving(null)} danger busy={removeAction.busy} title="Retirer ce membre ?" confirmLabel="Retirer"
        message={<>{removeAction.error && <Alert tone="error">{removeAction.error}</Alert>}<p className="mt-2"><strong>{removing?.name}</strong> perdra l’accès à l’organisation. Son historique est conservé. L’organisation doit garder au moins un administrateur actif.</p></>}
        onConfirm={() => void removeAction.run(async () => { await api.del(`/orgs/${orgId}/members/${removing?.id}`); setRemoving(null); members.reload(); })} />
    </>
  );
}
