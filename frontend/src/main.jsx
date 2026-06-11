import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ShowroomBootstrap } from './ShowroomBootstrap.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ShowroomBootstrap />
  </StrictMode>,
)
