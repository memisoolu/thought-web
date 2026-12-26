/** Platform detection so shortcuts and their labels match the user's keyboard. */

export const isMac = /mac|iphone|ipad/i.test(navigator.platform);

/** Turn a macOS shortcut label into its Windows/Linux equivalent (no-op on macOS). */
export function shortcutLabel(text) {
  if (isMac) return text;
  return text
    .replaceAll("⇧⌘", "Ctrl+Shift+")
    .replaceAll("⌘ + ", "Ctrl + ")
    .replaceAll("⌘", "Ctrl+")
    .replaceAll("⌥ ", "Alt + ");
}

/** Rewrite the static shortcut hints in index.html for the current platform. */
export function localizeShortcutHints() {
  if (isMac) return;
  for (const el of document.querySelectorAll("kbd, .shortcut-key")) {
    el.textContent = shortcutLabel(el.textContent);
  }
  for (const el of document.querySelectorAll("[title]")) {
    el.title = shortcutLabel(el.title);
  }
}
