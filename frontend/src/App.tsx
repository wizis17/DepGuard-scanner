import { Navigate, Route, Routes } from 'react-router'
import { RequireAuth, SignedOutOnly } from './auth/guards'
import { AppLayout } from './components/AppLayout'
import { HistoryPage } from './pages/HistoryPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProjectPage } from './pages/ProjectPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { ScanPage } from './pages/ScanPage'
import { SignInPage } from './pages/SignInPage'
import { SignUpPage } from './pages/SignUpPage'

/** Routes (guide §15 and wireframes). main.tsx wraps this in <BrowserRouter> and <AuthProvider>. */
export default function App() {
  return (
    <Routes>
      <Route element={<SignedOutOnly />}>
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/sign-up" element={<SignUpPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:projectId" element={<ProjectPage />} />
          <Route path="/projects/:projectId/history" element={<HistoryPage />} />
          <Route path="/scans/:scanId" element={<ScanPage />} />
        </Route>
      </Route>

      {/* The public landing page (wireframe 01) is week 12; until then / opens the app. */}
      <Route path="/" element={<Navigate to="/projects" replace />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
