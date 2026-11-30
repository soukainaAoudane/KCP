import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth/AuthContext';
import { AppLayout } from './components/layout/AppLayout';
import { OrgLayout } from './components/layout/OrgLayout';
import { NotificationsPage, ProfilePage } from './pages/Account';
import { AcceptInvitationPage, ForgotPasswordPage, LoginPage, OnboardingPage, RegisterPage, ResetPasswordPage } from './pages/AuthPages';
import { HomeRedirect, MyTasksPage, OrgDashboardPage } from './pages/Dashboard';
import { HandoverDetailPage } from './pages/HandoverDetail';
import { HandoverWizardPage, HandoversListPage } from './pages/Handovers';
import { KnowledgeCreatePage, KnowledgeDetailPage, KnowledgeListPage } from './pages/Knowledge';
import { LandingPage } from './pages/Landing';
import { MembersPage } from './pages/Members';
import { ReportPage, ReportsPage } from './pages/Reports';
import { SettingsPage } from './pages/Settings';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/connexion" element={<LoginPage />} />
      <Route path="/inscription" element={<RegisterPage />} />
      <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
      <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />
      <Route path="/invitations/accepter" element={<AcceptInvitationPage />} />
      <Route path="/onboarding" element={<RequireAuth><OnboardingPage /></RequireAuth>} />

      <Route path="/app" element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<HomeRedirect />} />
        <Route path="taches" element={<MyTasksPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profil" element={<ProfilePage />} />
        <Route path="o/:orgId" element={<OrgLayout />}>
          <Route index element={<OrgDashboardPage />} />
          <Route path="transmissions" element={<HandoversListPage />} />
          <Route path="transmissions/nouvelle" element={<HandoverWizardPage />} />
          <Route path="transmissions/:id" element={<HandoverDetailPage />} />
          <Route path="connaissances" element={<KnowledgeListPage />} />
          <Route path="connaissances/nouveau" element={<KnowledgeCreatePage />} />
          <Route path="connaissances/:id" element={<KnowledgeDetailPage />} />
          <Route path="membres" element={<MembersPage />} />
          <Route path="rapports" element={<ReportsPage />} />
          <Route path="rapports/:id" element={<ReportPage />} />
          <Route path="parametres" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
