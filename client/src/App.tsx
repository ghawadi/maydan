import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './lib/auth';
import { useI18n } from './lib/i18n';
import { FullPageLoader } from './components/ui';
import Landing from './pages/Landing';
import Auth from './pages/Auth';
import AppShell from './pages/AppShell';
import Dashboard from './pages/Dashboard';
import Quizzes from './pages/Quizzes';
import QuizEditor from './pages/QuizEditor';
import HistoryPage from './pages/History';
import Host from './pages/Host';
import Join from './pages/Join';
import Room from './pages/Room';
import CustomGames from './pages/CustomGames';
import CustomEditor from './pages/CustomEditor';

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const loc = useLocation();
  if (loading) return <FullPageLoader label={t('app.loading')} />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Auth />} />
      <Route path="/join" element={<Join />} />
      <Route path="/join/:code" element={<Join />} />
      <Route path="/room/:code" element={<Room />} />
      <Route
        path="/app"
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="quizzes" element={<Quizzes />} />
        <Route path="quizzes/:id" element={<QuizEditor />} />
        <Route path="custom" element={<CustomGames />} />
        <Route path="custom/:id" element={<CustomEditor />} />
        <Route path="history" element={<HistoryPage />} />
      </Route>
      <Route
        path="/host"
        element={
          <Protected>
            <Host />
          </Protected>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
