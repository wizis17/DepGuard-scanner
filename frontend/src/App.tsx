import { Route, Routes } from 'react-router'
import { RequireAuth, SignedOutOnly } from './auth/guards'
import { AppLayout } from './components/AppLayout'
import { PublicLayout } from './components/PublicLayout'
import { HistoryPage } from './pages/HistoryPage'
import { LandingPage } from './pages/LandingPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProjectPage } from './pages/ProjectPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { SamplePage } from './pages/SamplePage'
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

      {/* Public pages, for anyone (tracker 12.3, wireframe 01). */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/sample" element={<SamplePage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
