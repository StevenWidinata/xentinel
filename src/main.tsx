import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import '@fontsource-variable/bricolage-grotesque/wdth.css'
import '@fontsource-variable/figtree/wght.css'
import './index.css'
import { AppShell } from './components/AppShell'
import { Crash } from './routes/Crash'
import { Home } from './routes/Home'
import { Pending } from './routes/Pending'

// After a new version goes live, a tab still open on the old one asks for files that are gone.
// One reload brings it up to date; a second failure within a minute shows the error page instead
window.addEventListener('vite:preloadError', (e) => {
  if (!navigator.onLine) return
  try {
    const last = Number(sessionStorage.getItem('xentinel-reloaded') ?? 0)
    if (Date.now() - last < 60_000) return
    sessionStorage.setItem('xentinel-reloaded', String(Date.now()))
  } catch {
    return
  }
  e.preventDefault()
  window.location.reload()
})

// Home loads with the app because it is the usual first screen; every other page loads on its own
const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      {
        // Pages that break are replaced inside the shell, so the top bar still works
        errorElement: <Crash />,
        children: [
          { path: '/', element: <Home /> },
          { path: '/games', lazy: () => import('./routes/Library').then((m) => ({ Component: m.Library })) },
          { path: '/games/:slug', lazy: () => import('./routes/GameDetail').then((m) => ({ Component: m.GameDetail })) },
          { path: '/play/:slug', lazy: () => import('./routes/Play').then((m) => ({ Component: m.Play })) },
          { path: '/rooms', lazy: () => import('./routes/Rooms').then((m) => ({ Component: m.Rooms })) },
          { path: '/settings', lazy: () => import('./routes/Settings').then((m) => ({ Component: m.Settings })) },
          { path: '*', element: <Pending title="notFound.title" body="notFound.body" pose="stand" /> },
        ],
      },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
