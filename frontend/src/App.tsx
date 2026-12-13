import { Route, Routes as RouterRoutes } from "react-router";
import { withSentryReactRouterV7Routing } from "@sentry/react";
import LoginPage from "./components/LoginPage";
import ForgotPasswordPage from "./components/ForgotPasswordPage";
import ResetPasswordPage from "./components/ResetPasswordPage";
import ChangePasswordPage from "./components/ChangePasswordPage";
import UsersPage from "./components/UsersPage";
import RemindersPage from "./components/RemindersPage";
import EmailSettingsPage from "./components/EmailSettingsPage";
import KennelsPage from "./components/KennelsPage";
import CatsPage from "./components/CatsPage";
import ShiftReportsPage from "./components/ShiftReportsPage";
import ShiftReportFormPage from "./components/ShiftReportFormPage";
import ShiftReportDetailPage from "./components/ShiftReportDetailPage";
import CatDetailPage from "./components/CatDetailPage";
import KennelDetailPage from "./components/KennelDetailPage";
import PhotosPage from "./components/PhotosPage";
import NotificationsPage from "./components/NotificationsPage";
import HomePage from "./components/HomePage";
import FeedbackPage from "./components/FeedbackPage";
import FeedbackFormPage from "./components/FeedbackFormPage";
import FeedbackDetailPage from "./components/FeedbackDetailPage";
import RequireAuth from "./components/RequireAuth";
import RequireLocationAdmin from "./components/RequireLocationAdmin";
import { RequireOrganizationAdmin, RequireSuperAdmin } from "./components/RequirePlatformRole";
import PlatformSetupPage from "./components/PlatformSetupPage";
import OrganizationPage from "./components/OrganizationPage";
import ReloadPrompt from "./components/ReloadPrompt";

// Names Sentry navigation traces after the matched route (e.g. /cats/:id).
const Routes = withSentryReactRouterV7Routing(RouterRoutes);

export default function App() {
  return (
    <>
      <ReloadPrompt />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/account/password"
          element={
            <RequireAuth>
              <ChangePasswordPage />
            </RequireAuth>
          }
        />
        <Route
          path="/"
          element={
            <RequireAuth>
              <HomePage />
            </RequireAuth>
          }
        />
        <Route
          path="/cats"
          element={
            <RequireAuth>
              <CatsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/cats/:id"
          element={
            <RequireAuth>
              <CatDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/kennels"
          element={
            <RequireAuth>
              <KennelsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/kennels/:id"
          element={
            <RequireAuth>
              <KennelDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/photos"
          element={
            <RequireAuth>
              <PhotosPage />
            </RequireAuth>
          }
        />
        <Route
          path="/shift-reports"
          element={
            <RequireAuth>
              <ShiftReportsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/shift-reports/new"
          element={
            <RequireAuth>
              <ShiftReportFormPage />
            </RequireAuth>
          }
        />
        <Route
          path="/shift-reports/:id"
          element={
            <RequireAuth>
              <ShiftReportDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/shift-reports/:id/edit"
          element={
            <RequireAuth>
              <ShiftReportFormPage />
            </RequireAuth>
          }
        />
        <Route
          path="/notifications"
          element={
            <RequireAuth>
              <NotificationsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/feedback"
          element={
            <RequireAuth>
              <FeedbackPage />
            </RequireAuth>
          }
        />
        <Route
          path="/feedback/new"
          element={
            <RequireAuth>
              <FeedbackFormPage />
            </RequireAuth>
          }
        />
        <Route
          path="/feedback/:id"
          element={
            <RequireAuth>
              <FeedbackDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/feedback/:id/edit"
          element={
            <RequireAuth>
              <FeedbackFormPage />
            </RequireAuth>
          }
        />
        <Route
          path="/users"
          element={
            <RequireAuth>
              <RequireLocationAdmin>
                <UsersPage />
              </RequireLocationAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/reminders"
          element={
            <RequireAuth>
              <RequireLocationAdmin>
                <RemindersPage />
              </RequireLocationAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/organization"
          element={
            <RequireAuth>
              <RequireOrganizationAdmin>
                <OrganizationPage />
              </RequireOrganizationAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/organizations"
          element={
            <RequireAuth>
              <RequireSuperAdmin>
                <PlatformSetupPage />
              </RequireSuperAdmin>
            </RequireAuth>
          }
        />
        <Route
          path="/email-settings"
          element={
            <RequireAuth>
              <RequireLocationAdmin>
                <EmailSettingsPage />
              </RequireLocationAdmin>
            </RequireAuth>
          }
        />
      </Routes>
    </>
  );
}
