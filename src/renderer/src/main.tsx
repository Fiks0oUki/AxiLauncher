import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { I18nProvider } from './i18n'

const storedTheme = localStorage.getItem('axi-theme')
const themeClass =
  storedTheme === 'dark'
    ? 'dark'
    : storedTheme === 'winter'
      ? 'theme-winter'
      : storedTheme === 'newyear'
        ? 'theme-newyear'
        : storedTheme === 'secret'
          ? 'secret'
          : null
if (themeClass) {
  document.documentElement.classList.add(themeClass)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>
)
