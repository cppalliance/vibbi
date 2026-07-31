# vibbi - Manual Test Plan / QA Checklist

This is the tester-facing inventory of everything that ships in vibbi today, written as concrete, checkable steps: **do this -> expect that**. It is generated from the live command registry, keybinding table, and menu definitions, so it stays truthful where the README (marketing) does not.

- If a step fails, file a bug with the section number, the exact steps, and what you saw.
- Anything not in this document is either intentionally **not implemented yet** (see [Appendix B](#appendix-b--not-yet-implemented-known-deferrals)) or an undocumented extra worth reporting.

## Before you start

- **Platform**: Windows only, with the WebView2 runtime (bundled with recent Windows). vibbi does not run on macOS/Linux today.
- **Run a build**: `cargo tauri build` produces a release exe under `crates/vibbi-app/target/release/`, or `cargo tauri dev` for a dev window.
- **Language servers (for section 5)**: install `rust-analyzer` and `typescript-language-server` and make sure they are on `PATH`. Without them, LSP features degrade gracefully (a "No language server for the active editor" toast) rather than crashing.
- **AI features (for sections 13 and 15)**: set `ANTHROPIC_API_KEY` in the environment before launching. Without it, the rest of the app is fully usable; only chat and inline completion report a missing-key error.
- **A test workspace**: have a folder with a git repo, a few source files (`.ts`, `.rs`, `.md`, an image), and at least one subfolder handy.

## How to read the keybindings

- `Ctrl` means Ctrl on Windows.
- Chords shown in **Appendix A** are the ones actually wired to the global handler. Some editor keys (for example `Ctrl+F`, `F2`, `F12`, the fold chords) are handled *inside* the editor by CodeMirror; the palette/menu entries for those are labeled with their key but the key only works while an editor is focused.

---

## 0. Smoke test (5 minutes)

Run this first. If any of these fail, stop and report before deeper testing.

- [ ] App launches to a frameless window with a custom titlebar (menu bar left, window controls right).
- [ ] `Ctrl+Shift+P` opens the command palette and typing filters it.
- [ ] File menu -> Add Folder to Workspace opens a folder; the Explorer shows its tree.
- [ ] Clicking a file in the tree opens it in an editor tab with syntax highlighting.
- [ ] Type in the editor; text edits normally. `Ctrl+S` saves (title dirty dot clears).
- [ ] `` Ctrl+Shift+` `` opens a terminal that accepts input and shows output.
- [ ] Close and relaunch the app: your open folders, layout, and editors come back.

---

## 1. Window and chrome

- [ ] Titlebar drag region moves the window; double-click maximizes/restores.
- [ ] Minimize / Maximize / Close window controls work.
- [ ] Menu bar shows File, Edit, Go, View, Terminal, Help.
- [ ] Clicking a menu opens it; clicking another switches; Escape closes.
- [ ] Hold `Alt`: mnemonic letters underline (F, E, G, V, T, H).
- [ ] `Alt+F` (etc.) opens that menu; arrow keys move between items and menus; Enter runs; Escape closes.
- [ ] Invisible resize handles at window edges/corners resize the frameless window.

## 2. Command palette and Go to File

- [ ] `Ctrl+Shift+P` opens the palette listing every command as `Category: Title` with its shortcut on the right.
- [ ] Fuzzy typing narrows the list; Enter runs the highlighted command; Escape cancels.
- [ ] `Ctrl+P` opens Go to File; it fuzzy-matches on the whole workspace-relative path; Enter opens the file.
- [ ] With no folder open, `Ctrl+P` shows a "No files - open a folder first" prompt.

## 3. Workspace and Explorer

- [ ] File -> Add Folder to Workspace adds a root; multiple roots can be open at once.
- [ ] Expanding/collapsing folders works; file-type icons render.
- [ ] `Explorer: Collapse Folders in Explorer` (palette) collapses all expanded folders.
- [ ] Right-click a folder: New File..., New Folder... create inside it (with a name prompt).
- [ ] Right-click a file: New File.../New Folder... (beside it), Rename..., Delete, Copy Path, Copy Relative Path.
- [ ] Rename... renames on disk and the tree updates.
- [ ] Delete moves the item to the OS Recycle Bin (recoverable), after a confirm dialog.
- [ ] Copy Path / Copy Relative Path put the right path on the clipboard.
- [ ] Creating `x.y` via New File actually creates a file named `x.y` (no path corruption).
- [ ] External change on disk (create/delete a file in the folder) updates the tree live (file watcher).

## 4. Editor

Core editing (CodeMirror 6):

- [ ] Syntax highlighting for TypeScript, JavaScript, JSON, Rust, HTML, CSS, Markdown, Python, and a plaintext fallback.
- [ ] Line numbers, active-line highlight, bracket matching, auto-close brackets.
- [ ] Undo/redo (`Ctrl+Z` / `Ctrl+Y`).
- [ ] Multi-cursor: `Ctrl+D` selects next occurrence; `Alt+Click` adds a cursor; "select all occurrences" selects matches.
- [ ] Rainbow brackets, indent guides, trailing-whitespace highlight, and vertical rulers render.
- [ ] Minimap shows on the right and navigates on click.
- [ ] In-file search `Ctrl+F` opens the search panel (with a Replace row); `F3` / `Shift+F3` find next/prev.

Edit menu / line commands (also in palette, category "Editor"):

- [ ] Toggle Line Comment (`Ctrl+/`) and Toggle Block Comment (`Shift+Alt+A`).
- [ ] Move Line Up/Down (`Alt+Up` / `Alt+Down`).
- [ ] Copy Line Up/Down (`Shift+Alt+Up` / `Shift+Alt+Down`).
- [ ] Delete Line (`Ctrl+Shift+K`).
- [ ] Indent / Outdent (`Ctrl+]` / `Ctrl+[`).

Find and Replace:

- [ ] `Ctrl+F` opens find; `Ctrl+H` opens the panel focused for replace; Replace and Replace All work.
- [ ] Case-sensitive / whole-word / regex toggles in the panel behave.
- [ ] Palette "Edit: Find" and "Edit: Replace" open the panel on the active editor.

Folding:

- [ ] Fold / Unfold at cursor (`Ctrl+Shift+[` / `Ctrl+Shift+]`).
- [ ] Fold All / Unfold All (`Ctrl+Alt+[` / `Ctrl+Alt+]`, also in View menu).
- [ ] Toggle Fold (palette).
- [ ] Fold gutter markers appear next to foldable regions and toggle on click.

View / display settings:

- [ ] Toggle Word Wrap (`Alt+Z`).
- [ ] Increase / Decrease / Reset Font Size (palette).
- [ ] Toggle Theme (light/dark) restyles the editor and app.

Markdown preview:

- [ ] A markdown editor tab shows a preview toggle button (top-right); clicking it flips the tab between source and rendered preview.
- [ ] In preview, local images display and scale to the width (no runaway horizontal scrollbar).
- [ ] YAML frontmatter renders as a metadata table, not a giant heading.
- [ ] HTML comments are hidden; literal XML/HTML tags remain visible; coding ligatures are off (e.g. `<!--` shows as four characters).

Git decorations:

- [ ] Editor gutter shows change bars (added/modified/deleted) against HEAD.
- [ ] Current-line git blame annotation shows author/relative time for committed lines.

## 5. Language intelligence (LSP)

Open a `.rs` file (rust-analyzer) or `.ts` file (typescript-language-server). No console window should pop up when a server starts.

- [ ] Autocomplete: completions appear as you type / on `Ctrl+Space`.
- [ ] Hover: hovering a symbol shows type/doc tooltip.
- [ ] Diagnostics: errors/warnings underline in the editor and populate the Problems panel; counts show in the status bar.
- [ ] Clicking a Problems entry jumps to that location.
- [ ] Outline view (Activity Bar) shows the document symbol tree; clicking a symbol jumps to it; it refreshes as you edit.
- [ ] Breadcrumbs show the symbol path at the cursor.
- [ ] Sticky scroll: enclosing scope headers pin at the top while scrolling.
- [ ] Rename Symbol (`F2`) renames across the file/project via the server.
- [ ] Format Document (`Shift+Alt+F`) reformats.
- [ ] Go to Definition (`F12`) jumps to the definition.
- [ ] Find All References (`Shift+F12`) lists references in a panel.
- [ ] With no server installed, each of the above shows a graceful "No language server" toast instead of failing.

## 6. Navigation

- [ ] Go to File `Ctrl+P` (see section 2).
- [ ] Go to Line/Column `Ctrl+G`: type a line number (e.g. `42` or `42:8`) and jump there.
- [ ] Clicking the `Ln x, Col y` status-bar item also opens Go to Line; Enter/Space on it (keyboard) does too.
- [ ] Go to Symbol in Editor `Ctrl+Shift+O`: quick-pick of the file's symbols; Enter jumps.
- [ ] Focus Next / Previous Part `F6` / `Shift+F6` cycles focus across sidebar, editor, panel, etc.

## 7. Editor tabs and splits

- [ ] Opening multiple files creates tabs in the editor group.
- [ ] Split Editor Right (`Ctrl+\`) and Split Editor Down (palette/View menu) create side-by-side / stacked groups showing the same doc, kept in sync.
- [ ] Close Editor (`Ctrl+W`) closes the active tab.
- [ ] Close Other Editors / Close All Editors (File menu / palette) behave; reserved panels (sidebar, terminal, agent) are untouched.
- [ ] Reopen Closed Editor (`Ctrl+Shift+T`) reopens the most recently closed file; repeat walks back the history; empty history shows a toast.
- [ ] Dragging a tab to another group / splitting by drag works and shows a normal drop cursor (no "no-drop" icon).

## 8. Layout, panels, and view

- [ ] Toggle Primary Side Bar `Ctrl+B` hides/shows the sidebar without losing its width or tree state.
- [ ] Activity Bar buttons switch between Explorer / Search / Source Control / Outline.
- [ ] Toggle Panel `Ctrl+J` shows/hides the bottom panel.
- [ ] Toggle Activity Bar Visibility and Toggle Status Bar Visibility (palette / View menu) work.
- [ ] Every region (sidebar, editor groups, bottom panel, agent) resizes via draggable sashes.
- [ ] Reset Layout (View menu) restores the default arrangement.
- [ ] UI zoom: `Ctrl+=` / `Ctrl+-` / `Ctrl+0` (and numpad equivalents) zoom in/out/reset; the zoom % shows in the status bar and clicking it resets.
- [ ] Zoom also repositions the embedded browser panel correctly (no misalignment).

## 9. Terminal

- [ ] New Terminal `` Ctrl+Shift+` `` opens a terminal that runs your default shell and echoes input/output.
- [ ] Split Terminal `Ctrl+Shift+5` adds a side-by-side terminal.
- [ ] Multiple terminal tabs; the "+" affordance opens another.
- [ ] A shell profile picker offers available shells (PowerShell, cmd, etc.).
- [ ] Terminal search overlay finds text in the buffer.
- [ ] URLs are clickable (open in system browser); file paths are detected as links.
- [ ] Resizing the panel reflows the terminal; Unicode and colors render.
- [ ] The terminal opens without a "failed to load" error (proposed-API addons enabled).

## 10. Embedded browser

- [ ] Open Browser `Ctrl+Shift+B` opens a browser panel in the editor area (never inside the sidebar).
- [ ] Address bar navigates; back/forward/reload/stop work.
- [ ] The page renders as a real WebView2 child (not an iframe); scrolling/interaction work.
- [ ] Moving/resizing/activating the panel keeps the web content aligned to the panel rectangle; switching tabs hides it.

## 11. Source Control (git)

Open a folder that is a git repo and make some edits.

- [ ] Source Control view lists changes split into **Staged Changes** and **Changes** groups, each with a status badge (M/A/D/U).
- [ ] Per-file Stage / Unstage buttons (and the row context menu) move files between groups.
- [ ] Stage All / Unstage All group actions work.
- [ ] Entering a message and committing commits (staged files if any are staged, else all).
- [ ] Discard Changes on a tracked file reverts it (after confirm); on an untracked file moves it to trash.
- [ ] Discarding file A does not touch a separately-modified file B.
- [ ] Clicking a changed file opens its diff.
- [ ] The status bar shows the branch name.

## 12. Global search

- [ ] Search view (Activity Bar / `Ctrl+Shift+F`) searches across all workspace roots.
- [ ] Literal and regex queries; case-sensitive and whole-word toggles.
- [ ] Include / exclude glob filters narrow results.
- [ ] Results are gitignore-aware and binary files are skipped.
- [ ] Clicking a result opens the file at that match.

## 13. Agent (AI chat)

Requires `ANTHROPIC_API_KEY`.

- [ ] The Agent panel is docked on the right; New Agent (palette / "+" on the tab bar) adds a conversation tab.
- [ ] Sending a message streams the reply token by token.
- [ ] Markdown renders live and sanitized; code blocks are syntax-highlighted (Shiki).
- [ ] The view sticks to the bottom while streaming unless you scroll up.
- [ ] Model selection persists across restart.
- [ ] Without a key, sending reports a clear missing-key error and the rest of the app keeps working.

## 14. Settings

- [ ] Open Settings `Ctrl+,` opens the Settings panel.
- [ ] Color Theme (Dark/Light) applies immediately.
- [ ] Word Wrap toggle matches `Alt+Z`.
- [ ] Auto Inline Completion toggle enables/disables auto-trigger (see section 15).
- [ ] Editor font size and UI zoom controls apply.
- [ ] All settings persist across restart.

## 15. Inline AI completion

Requires `ANTHROPIC_API_KEY`.

- [ ] `Alt+\` requests a ghost-text completion at the cursor.
- [ ] `Tab` accepts the ghost text; `Escape` dismisses it.
- [ ] With Auto Inline Completion enabled (settings), a suggestion appears after a typing pause.
- [ ] The API key is never shown in the UI or logs.

## 16. Persistence and restore

- [ ] Open roots, Dockview layout (including sidebar and every agent/terminal tab), theme, UI zoom, and chat model all restore after relaunch.
- [ ] A layout saved before a feature existed still loads (reconciled forward), keeping your editors/splits.
- [ ] Restored editor tabs do not show empty "ghost" buffers for files that could not be re-read.

## 17. Accessibility

- [ ] Keyboard focus shows a visible focus ring on interactive elements.
- [ ] `F6` / `Shift+F6` moves focus across workbench parts.
- [ ] Status bar exposes a landmark role; the Ln/Col and Problems items are keyboard-operable.
- [ ] Editor content exposes an ARIA label (file name + language) to screen readers.
- [ ] Reduced-motion and forced-colors OS settings are respected (animations off / high-contrast).

## 18. Security and isolation (spot-check)

These are structural guarantees; a quick sanity check:

- [ ] The embedded browser cannot invoke app commands (it is a permission-less webview). Loading an arbitrary site does not give it filesystem/terminal/chat access.
- [ ] Filesystem operations outside the opened workspace roots are rejected.

---

## Appendix A - Keybinding reference

Globally-bound chords (from the keybinding registry):

- `Ctrl+Shift+P` - Show All Commands
- `Ctrl+P` - Go to File
- `Ctrl+G` - Go to Line/Column
- `Ctrl+Shift+O` - Go to Symbol in Editor
- `Ctrl+H` - Replace (opens search panel)
- `Ctrl+Shift+F` - Find in Files
- `Ctrl+B` - Toggle Primary Side Bar
- `Ctrl+J` - Toggle Panel
- `Ctrl+,` - Open Settings
- `F6` / `Shift+F6` - Focus Next / Previous Part
- `Ctrl+Shift+B` - Open Browser
- `Ctrl+N` - New File
- `Ctrl+S` - Save
- `Ctrl+W` - Close Editor
- `Ctrl+Shift+T` - Reopen Closed Editor
- `Ctrl+\` - Split Editor Right
- `Ctrl+=` / `Ctrl+Shift+=` - Zoom In (numpad `+` too)
- `Ctrl+-` - Zoom Out (numpad `-` too)
- `Ctrl+0` - Reset Zoom (numpad `0` too)
- `Alt+Z` - Toggle Word Wrap
- `Alt+\` - Trigger Inline Completion
- `` Ctrl+Shift+` `` - New Terminal
- `Ctrl+Shift+5` - Split Terminal

Editor-focused chords (handled by CodeMirror while an editor has focus):

- `Ctrl+F` - Find; `F3` / `Shift+F3` - Find Next / Previous
- `F2` - Rename Symbol; `Shift+Alt+F` - Format Document
- `F12` - Go to Definition; `Shift+F12` - Find All References
- `Ctrl+/` - Toggle Line Comment; `Shift+Alt+A` - Toggle Block Comment
- `Alt+Up`/`Down` - Move Line; `Shift+Alt+Up`/`Down` - Copy Line; `Ctrl+Shift+K` - Delete Line
- `Ctrl+]` / `Ctrl+[` - Indent / Outdent
- `Ctrl+Shift+[` / `Ctrl+Shift+]` - Fold / Unfold; `Ctrl+Alt+[` / `Ctrl+Alt+]` - Fold All / Unfold All
- `Ctrl+D` - Select Next Occurrence

## Appendix B - Not yet implemented / known deferrals

Do **not** file bugs against these; they are planned but not built. Report only if you find a broken affordance that pretends to offer them.

Editor / LSP:

- Code Actions / Quick Fix (`Ctrl+.`) and the lightbulb.
- Peek Definition / Peek References (inline peek widget).
- Go to Symbol in Workspace (`Ctrl+T`).
- Fold to a specific level (fold level N).

Find / Replace:

- Replace in Files (global replace across the workspace). Global *search* works; global replace does not.

Editor tabs:

- Right-click tab context menu, `Ctrl+Tab` MRU switching, and pinned tabs. (The close/reopen commands in section 7 do exist.)

SCM / diff:

- Next/previous change navigation, inline vs side-by-side diff toggle, branch switcher, and stage-selected-hunk. (Branch name is shown but not switchable.)

Navigation / breadcrumbs:

- Clicking a breadcrumb segment to open a sibling dropdown.

Status bar:

- Language-mode picker, indentation (tabs/spaces + size) picker, EOL (LF/CRLF), and encoding pickers. (Click Ln/Col -> Go to Line does work.)

Settings:

- Searchable settings UI and the broader editor settings (tab size, insert spaces, render whitespace, line numbers, cursor style, minimap toggle, format-on-save, trim trailing whitespace, auto-save).
- Keybindings editor UI (view/search/rebind).

Layout / views:

- Zen Mode and full-screen toggle.
- Secondary (right) side bar and moving views between bars; Open Editors section in the Explorer.

Misc:

- Markdown side-by-side preview, Timeline view (per-file git history), Welcome tab.
- Importing VS Code / TextMate themes.

AI / agent (deferred by request):

- Agentic MCP tool loop, human-in-the-loop checkpoints, `@codebase` retrieval, ACP, and browser-as-agent-tool. (Streaming chat and manual/auto inline completion in sections 13 and 15 do exist.)

Distribution:

- Signed installers, auto-update feed, and crash reporting are not yet verified.

---

*2026-07-31 - Opus 4.8*
