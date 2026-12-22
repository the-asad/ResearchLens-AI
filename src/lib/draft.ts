/**
 * Carries an unsent question or claim from the dashboard to its page, in this tab only. It never goes in
 * the address bar and nothing is sent by it: the reader still presses the button on the page that opens.
 */
export type DraftKind = "chat" | "verify";
const key = (kind: DraftKind) => `researchlens-draft-${kind}`;

export function saveDraft(kind: DraftKind, text: string) {
  try {
    sessionStorage.setItem(key(kind), text);
  } catch {
    // Storage can be blocked. The page still opens, with an empty field.
  }
}

export function takeDraft(kind: DraftKind) {
  try {
    const text = sessionStorage.getItem(key(kind));
    sessionStorage.removeItem(key(kind));
    return text;
  } catch {
    return null;
  }
}
