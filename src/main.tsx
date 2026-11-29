import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import '@fontsource-variable/bricolage-grotesque/wdth.css'
import '@fontsource-variable/figtree/wght.css'
import './index.css'
import { AppShell } from './components/AppShell'
import { Home } from './routes/Home'
import { Pending } from './routes/Pending'
import { Library } from './routes/Library'
import { GameDetail } from './routes/GameDetail'
import { Settings } from './routes/Settings'
import { Rooms } from './routes/Rooms'
import { Play } from './routes/Play'

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/games', element: <Library /> },
      { path: '/games/:slug', element: <GameDetail /> },
      { path: '/play/:slug', element: <Play /> },
      { path: '/rooms', element: <Rooms /> },
      { path: '/settings', element: <Settings /> },
      { path: '*', element: <Pending title="notFound.title" body="notFound.body" pose="stand" /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
