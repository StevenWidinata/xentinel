import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import '@fontsource-variable/bricolage-grotesque/wdth.css'
import '@fontsource-variable/figtree/wght.css'
import './index.css'
import { AppShell } from './components/AppShell'
import { Home } from './routes/Home'
import { Pending } from './routes/Pending'

// Home loads with the app because it is the usual first screen; every other page loads on its own
const router = createBrowserRouter([
  {
    element: <AppShell />,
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
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
