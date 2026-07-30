// Copy-to-clipboard for the transcript's code blocks. This is a distinct
// concern from rendering Markdown to safe HTML (see `markdown.ts`): here we only
// wire the copy button that the rendered `<pre>` carries. One delegated click
// handler covers every block, now and after bubbles are re-rendered.

// Wires up copy-code buttons under a container via one delegated click handler,
// so it survives bubbles being re-rendered. On click it reads the raw code back
// off the block's `<code>` text and writes it to the clipboard, flashing a
// brief "Copied" confirmation. Call once with the transcript element.
export function installCodeCopy(root: HTMLElement): void {
  root.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest?.(".vibbi-chat-copy") as HTMLElement | null;
    if (!button) {
      return;
    }
    const code = button.closest("pre")?.querySelector("code");
    void copyText(code?.textContent ?? "", button);
  });
}

// Writes `text` to the clipboard and flashes a brief confirmation on `button`,
// restoring its original label after a short delay. A clipboard failure is
// swallowed: copy is a convenience, not a critical path.
async function copyText(text: string, button: HTMLElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return;
  }
  const original = button.textContent;
  button.textContent = "Copied";
  window.setTimeout(() => {
    button.textContent = original;
  }, 1200);
}
