import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n/index.js'
import { AppRoot } from './AppRoot.jsx'
import { initFrontendMonitoring } from './monitoring.js'

// Moved out of an inline <script> in index.html so the frontend CSP can ship
// script-src without 'unsafe-inline' (SEC-001/SEC-002).
if (location.pathname === '/admin' || location.pathname.startsWith('/admin/')) {
  const robots = document.createElement('meta')
  robots.name = 'robots'
  robots.content = 'noindex, nofollow'
  document.head.appendChild(robots)
}

initFrontendMonitoring()
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppRoot />
  </StrictMode>,
)
