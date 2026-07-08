import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n/index.js'
import { AppRoot } from './AppRoot.jsx'
import { initFrontendMonitoring } from './monitoring.js'

initFrontendMonitoring()
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppRoot />
  </StrictMode>,
)
