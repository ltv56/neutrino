import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import { installTooltips } from './components/common/tooltipLayer'
import { installTableStyle } from './lib/tableStyle'
import App from './App.tsx'

installTooltips()
installTableStyle()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
