/* @refresh reload */
import { render } from 'solid-js/web'
// JetBrains Mono (OFL), bundled offline via @fontsource so Vite emits the
// WOFF2/WOFF into the build - no CDN, no runtime fetch. Weights 400 (body) and
// 600 (bold) are the ones the mono contexts actually use. Latin subset only.
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-600.css'
import './index.css'
import App from './App.tsx'

const root = document.getElementById('root')

render(() => <App />, root!)
