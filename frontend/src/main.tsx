import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import 'katex/dist/katex.min.css'
import './styles/tokens.css'
import './styles/index.css'
import App from './App'
import { TooltipProvider } from './components/tooltip'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider delayDuration={350}><App /></TooltipProvider>
  </StrictMode>,
)
