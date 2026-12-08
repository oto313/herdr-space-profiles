// The bin: spaces put away instead of closed. A binned space keeps its tabs, out of the list (the sidebar
// stops its Claude chats and resumes them on restore); it is closed
// for good when deleted from the bin, or after settings "bin.days" days there (default 5, 0: never).
// Kept in shared state ("space.bin": space id -> { at }), so the menu and the sidebar see the same bin.
import { shared, setShared, spaces, run, openOverlay } from "herdr";

export const BIN_DAYS = 5;
export const binned = () => shared("space.bin") ?? {};

// Put a space in the bin. The shown space gives way to the next one outside it.
export function toBin(id) {
  const bin = { ...binned(), [id]: { at: Date.now() } };
  setShared("space.bin", bin);
  const sp = spaces();
  if (sp.find((s) => s.id === id)?.active) {
    const next = sp.find((s) => s.id !== id && !bin[s.id]);
    if (next) run("space.select", { id: next.id });
  }
}

export function restore(id) {
  const bin = { ...binned() };
  delete bin[id];
  setShared("space.bin", bin);
}

// The dialog that deletes a binned space, after showing what goes with it (bin-delete.js).
export const askDelete = (id) => openOverlay({ mod: "space-profiles", kind: "dialog", width: 520, height: 300, props: { role: "bin-delete", id } });

// "3d", "5h", "now": how long ago.
export function ago(at) {
  const m = Math.max(0, Date.now() - at) / 60000;
  return m < 1 ? "now" : m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
