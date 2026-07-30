// Pure predicates that classify a Dockview panel id by the workbench region it
// belongs to. Deliberately dependency-free (no imports) so any module - the
// editor service, the chat service, the dock reconcile - can classify a panel
// id without pulling in the dock, and so the region prefixes have a single
// source of truth (no drift between the editor and chat services). The side
// bar's singleton id stays with its panel in shell/sidebarPanel.ts.

// Marks a Dockview panel as an editor tab: one editor buffer per panel, keyed
// by the document id (`editor:<docId>`).
export const EDITOR_PANEL_PREFIX = "editor:";

// Marks a Dockview panel as a chat/agent tab. The numeric suffix (`chat-<n>`)
// is allocated by services/chat.ts; only the prefix is needed to classify one.
export const CHAT_PANEL_PREFIX = "chat-";

// Marks a Dockview panel as a terminal tab. The numeric suffix (`terminal-<n>`)
// is allocated by services/terminal.ts; only the prefix is needed to classify
// one.
export const TERMINAL_PANEL_PREFIX = "terminal-";

// The pre-multi-tab singleton terminal id. Unlike the legacy `"chat"` id (which
// no fresh layout produces), the default layout still seeds this exact id, so it
// must classify as a terminal panel for the group to be found and revealed.
export const LEGACY_TERMINAL_PANEL_ID = "terminal";

// Whether a panel id is an editor tab.
export function isEditorPanelId(id: string): boolean {
  return id.startsWith(EDITOR_PANEL_PREFIX);
}

// Whether a panel id is a chat/agent tab.
export function isChatPanelId(id: string): boolean {
  return id.startsWith(CHAT_PANEL_PREFIX);
}

// Whether a panel id is a terminal tab: a `terminal-<n>` tab or the legacy
// singleton `"terminal"` the default layout still seeds. `"problems"` and
// `"output"` share the bottom panel group but are not terminals, so they do not
// match.
export function isTerminalPanelId(id: string): boolean {
  return id === LEGACY_TERMINAL_PANEL_ID || id.startsWith(TERMINAL_PANEL_PREFIX);
}
