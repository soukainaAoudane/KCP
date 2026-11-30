import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, TextField } from '../components/ui';
import { api, resetCsrf, toQuery } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useAction, useAsync } from '../lib/hooks';
import type { NotificationRow, Paged } from '../lib/types';

export function NotificationsPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, error, loading, reload } = useAsync(
    () => api.get<Paged<NotificationRow> & { unread: number }>(`/notifications${toQuery({ page, pageSize: 20, unread: unreadOnly ? 'true' : undefined })}`),
    `notif-${page}-${unreadOnly}`,
  );
  const { run, busy } = useAction();

  const open = (n: NotificationRow) =>
    void run(async () => {
      if (!n.read) await api.post(`/notifications/${n.id}/read`);
      if (n.link) navigate(n.link);
      else reload();
    });
  const readAll = () => void run(async () => { await api.post('/notifications/read-all'); reload(); });

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Invitations, assignations, soumissions, clarifications, validations et échéances."
        actions={<Button variant="secondary" loading={busy} onClick={readAll}>Tout marquer comme lu</Button>}
      />
      <label className="mb-4 flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} className="h-4 w-4 rounded border-slate-300 text-accent-600" />
        Afficher uniquement les non lues
      </label>
      {loading ? <LoadingBlock /> : error || !data ? <ErrorState error={error} retry={reload} /> : data.items.length === 0 ? (
        <EmptyState title={unreadOnly ? 'Aucune notification non lue' : 'Aucune notification'} description="Vous serez prévenu ici des actions qui vous concernent." />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-sm">
            {data.items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n)} className={`flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 ${n.read ? '' : 'bg-accent-50/40'}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-accent-600'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium text-navy-900">{n.title}{!n.read && <Badge tone="teal">Nouveau</Badge>}</span>
                    <span className="block text-sm text-slate-600">{n.body}</span>
                    <span className="block text-xs text-slate-500">{fmtDateTime(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>
      )}
    </>
  );
}

export function ProfilePage() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [locale, setLocale] = useState(user?.locale ?? 'fr');
  const profile = useAction();
  const [saved, setSaved] = useState(false);
  const pw = useAction();
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [pwDone, setPwDone] = useState(false);

  const saveProfile = (event: FormEvent) => {
    event.preventDefault();
    void profile.run(async () => { await api.patch('/me', { name, locale }); await refresh(); setSaved(true); });
  };
  const changePassword = (event: FormEvent) => {
    event.preventDefault();
    void pw.run(async () => {
      await api.post('/me/password', passwords);
      resetCsrf();
      setPasswords({ currentPassword: '', newPassword: '' });
      setPwDone(true);
    });
  };
  return (
    <>
      <PageHeader title="Mon profil" description="Informations personnelles et sécurité du compte." />
      <div className="grid max-w-3xl gap-6">
        <Card title="Informations">
          <form onSubmit={saveProfile} className="space-y-4" noValidate>
            {profile.error && <Alert tone="error">{profile.error}</Alert>}
            {saved && <Alert tone="success">Profil enregistré.</Alert>}
            <TextField label="Nom complet" value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
            <TextField label="Adresse e-mail" value={user?.email ?? ''} disabled hint="L’adresse e-mail ne peut pas être modifiée." readOnly />
            <SelectField label="Langue de l’interface" value={locale} onChange={(e) => setLocale(e.target.value)} hint="Le français est disponible ; l’anglais et l’arabe sont prévus.">
              <option value="fr">Français</option>
              <option value="en" disabled>English (bientôt)</option>
              <option value="ar" disabled>العربية (bientôt)</option>
            </SelectField>
            <Button type="submit" loading={profile.busy}>Enregistrer</Button>
          </form>
        </Card>
        <Card title="Changer le mot de passe">
          <form onSubmit={changePassword} className="space-y-4" noValidate>
            {pw.error && <Alert tone="error">{pw.error}</Alert>}
            {pwDone && <Alert tone="success">Mot de passe modifié. Vos autres sessions ont été fermées.</Alert>}
            <TextField label="Mot de passe actuel" type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })} />
            <TextField label="Nouveau mot de passe" type="password" autoComplete="new-password" hint="12 caractères minimum, avec lettres et chiffres." value={passwords.newPassword} onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })} />
            <Button type="submit" loading={pw.busy}>Modifier le mot de passe</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
