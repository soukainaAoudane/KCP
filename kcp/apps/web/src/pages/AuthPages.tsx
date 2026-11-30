import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AuthShell } from '../components/layout/PublicLayout';
import { Alert, Button, LoadingBlock, TextField } from '../components/ui';
import { api } from '../lib/api';
import { useAction, useAsync } from '../lib/hooks';
import { orgTypeLabel, roleLabel } from '../i18n/fr';

/** Only same-site relative paths are accepted as post-login redirects (no open redirect). */
export function safeRedirect(value: string | null, fallback: string): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}

export function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get('redirect');
  const { run, busy, error } = useAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  if (user) return <Navigate to={safeRedirect(redirect, '/app')} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await login(email, password);
      navigate(safeRedirect(redirect, '/app'), { replace: true });
    });
  };
  const suffix = redirect ? `?redirect=${encodeURIComponent(redirect)}` : '';
  return (
    <AuthShell title="Connexion" subtitle="Accédez à vos organisations." footer={<>Pas encore de compte ? <Link className="font-medium text-accent-700 underline" to={`/inscription${suffix}`}>Créer un compte</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Adresse e-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label="Mot de passe" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" loading={busy} className="w-full">Se connecter</Button>
        <p className="text-center text-sm"><Link className="text-accent-700 underline" to="/mot-de-passe-oublie">Mot de passe oublié ?</Link></p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { register, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get('redirect');
  const { run, busy, error } = useAction();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  if (user) return <Navigate to={safeRedirect(redirect, '/onboarding')} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await register(form.name, form.email, form.password);
      navigate(safeRedirect(redirect, '/onboarding'), { replace: true });
    });
  };
  const suffix = redirect ? `?redirect=${encodeURIComponent(redirect)}` : '';
  return (
    <AuthShell title="Créer un compte" subtitle="Commencez à structurer vos passations." footer={<>Déjà inscrit ? <Link className="font-medium text-accent-700 underline" to={`/connexion${suffix}`}>Se connecter</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Nom complet" autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <TextField label="Adresse e-mail" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <TextField label="Mot de passe" type="password" autoComplete="new-password" required hint="12 caractères minimum, avec lettres et chiffres." value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <Button type="submit" loading={busy} className="w-full">Créer mon compte</Button>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { run, busy, error } = useAction();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    });
  };
  return (
    <AuthShell title="Mot de passe oublié" footer={<Link className="text-accent-700 underline" to="/connexion">Retour à la connexion</Link>}>
      {sent ? (
        <Alert tone="success" title="Demande enregistrée">
          Si un compte correspond à cette adresse, un lien de réinitialisation valable 1 heure a été envoyé.
          En développement local sans service e-mail, ce lien s’affiche dans la console du serveur API.
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Adresse e-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy} className="w-full">Envoyer le lien</Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { run, busy, error } = useAction();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.post('/auth/reset-password', { token, password });
      setDone(true);
    });
  };
  return (
    <AuthShell title="Nouveau mot de passe">
      {done ? (
        <Alert tone="success" title="Mot de passe modifié">Toutes vos sessions ont été fermées. <Link className="underline" to="/connexion">Se connecter</Link></Alert>
      ) : !token ? (
        <Alert tone="error">Lien invalide : le jeton est absent.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Nouveau mot de passe" type="password" autoComplete="new-password" required hint="12 caractères minimum, avec lettres et chiffres." value={password} onChange={(e) => setPassword(e.target.value)} />
          <Button type="submit" loading={busy} className="w-full">Enregistrer</Button>
        </form>
      )}
    </AuthShell>
  );
}

interface InvitationPreview { organizationName: string; email: string; roles: string[]; expiresAt: string }

export function AcceptInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const preview = useAsync(() => api.get<InvitationPreview>(`/invitations/preview?token=${encodeURIComponent(token)}`), `inv-${token}`);
  const { run, busy, error } = useAction();
  const here = `/invitations/accepter?token=${encodeURIComponent(token)}`;

  if (preview.loading) return <AuthShell title="Invitation"><LoadingBlock /></AuthShell>;
  if (preview.error || !preview.data) {
    return <AuthShell title="Invitation"><Alert tone="error" title="Invitation invalide ou expirée">Demandez à l’administrateur de vous en envoyer une nouvelle.</Alert></AuthShell>;
  }
  const accept = () =>
    void run(async () => {
      const res = await api.post<{ organizationId: string }>('/invitations/accept', { token });
      await refresh();
      navigate(`/app/o/${res.organizationId}`, { replace: true });
    });
  return (
    <AuthShell title="Vous êtes invité(e)" subtitle={`Rejoignez « ${preview.data.organizationName} » sur KCP.`}>
      <p className="text-sm text-slate-700">Invitation adressée à <strong>{preview.data.email}</strong> avec le(s) rôle(s) : {preview.data.roles.map((r) => roleLabel[r] ?? r).join(', ')}.</p>
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
      {user ? (
        <div className="mt-5">
          <p className="mb-3 text-xs text-slate-500">Connecté en tant que {user.email}. L’invitation n’est valable que pour l’adresse indiquée ci-dessus.</p>
          <Button onClick={accept} loading={busy} className="w-full">Accepter l’invitation</Button>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-3">
          <Link className="rounded-md bg-accent-600 px-4 py-2 text-center text-sm font-medium text-white hover:bg-accent-700" to={`/inscription?redirect=${encodeURIComponent(here)}`}>Créer un compte pour accepter</Link>
          <Link className="rounded-md px-4 py-2 text-center text-sm font-medium text-navy-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50" to={`/connexion?redirect=${encodeURIComponent(here)}`}>J’ai déjà un compte</Link>
        </div>
      )}
    </AuthShell>
  );
}

export function OnboardingPage() {
  const { refresh, organizations } = useAuth();
  const navigate = useNavigate();
  const { run, busy, error } = useAction();
  const [name, setName] = useState('');
  const [type, setType] = useState<'ASSOCIATION' | 'COMPANY'>('ASSOCIATION');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const res = await api.post<{ organization: { id: string } }>('/orgs', { name, type });
      await refresh();
      navigate(`/app/o/${res.organization.id}`, { replace: true });
    });
  };
  return (
    <AuthShell title="Créer votre organisation" subtitle="Le type choisi détermine les catégories et le modèle de transmission proposés. Vous pourrez ensuite les adapter.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Nom de l’organisation" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Club Robotique de l’ENSA" />
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-navy-800">Type d’organisation</legend>
          <div className="grid gap-3">
            {(['ASSOCIATION', 'COMPANY'] as const).map((value) => (
              <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${type === value ? 'border-accent-600 bg-accent-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input type="radio" name="org-type" value={value} checked={type === value} onChange={() => setType(value)} className="mt-1 text-accent-600 focus:ring-accent-600" />
                <span>
                  <span className="block text-sm font-semibold text-navy-800">{orgTypeLabel[value]}</span>
                  <span className="block text-xs text-slate-600">{value === 'ASSOCIATION' ? 'Passation entre bureaux : événements, partenaires, budget, calendrier.' : 'Transfert de poste : responsabilités, procédures, projets, outils, contacts.'}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" loading={busy} className="w-full">Créer l’organisation</Button>
        {organizations.length > 0 && <p className="text-center text-sm"><Link className="text-accent-700 underline" to="/app">Annuler</Link></p>}
      </form>
    </AuthShell>
  );
}

