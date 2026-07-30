/* @refresh reload */
import { render } from 'solid-js/web'
// JetBrains Mono (OFL), bundled offline via @fontsource so Vite emits the
// WOFF2/WOFF into the build - no CDN, no runtime fetch. Weights 400 (body) and
// 600 (bold) are the ones the mono contexts actually use. Latin subset only.
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-600.css'
// Codicons (code MIT, icons CC-BY-4.0) for all chrome glyphs. Importing the
// package's own codicon.css makes Vite emit both the CSS and the relatively
// @font-face-referenced codicon.ttf into the build, so the icon font ships and
// loads offline - no CDN, no runtime fetch.
import '@vscode/codicons/dist/codicon.css'
import './index.css'
import App from './App.tsx'

const root = document.getElementById('root')

render(() => <App />, root!)
