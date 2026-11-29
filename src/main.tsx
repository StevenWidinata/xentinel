import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import '@fontsource-variable/bricolage-grotesque/wdth.css'
import '@fontsource-variable/figtree/wght.css'
import './index.css'
import { AppShell } from './components/AppShell'
import { Home } from './routes/Home'
import { Pending } from './routes/Pending'

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/games', element: <Pending title="pending.gamesTitle" body="pending.gamesBody" /> },
      { path: '/rooms', element: <Pending title="pending.roomsTitle" body="pending.roomsBody" pose="wave" /> },
      { path: '/settings', element: <Pending title="pending.settingsTitle" body="pending.settingsBody" /> },
      { path: '*', element: <Pending title="notFound.title" body="notFound.body" pose="stand" /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
