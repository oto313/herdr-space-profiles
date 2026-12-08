// Folders of the sidebar's spaces list. A space is in the folder picked when it was made (the new-space
// menu) or the one it was moved to since, else at the top level. Kept in shared state "space.dirs":
//   list    the folders (they stay when empty)
//   of      space id -> folder name, "" or none for the top level
//   pinned  true once the spaces that older versions put in a folder by what started them were written to `of`
// "space.dirs.next" hands the menu's pick to the sidebar: { dir, at, known: the space ids before it was made }.
import { shared, setShared, openOverlay, spaces, run } from "herdr";

const KEY = "space.dirs";
export function dirs() {
  const d = shared(KEY) ?? {};
  return { list: d.list ?? [], of: d.of ?? {}, pinned: d.pinned === true };
}

// The folder a space is in, or null.
export const dirOf = (d, id) => d.of[id] || null;

// Make a space (space.new's arguments) in a folder: the sidebar puts it there once Herdr lists it.
export function newSpace(args, dir) {
  if (dir) setShared("space.dirs.next", { dir, at: Date.now(), known: spaces().map((s) => s.id) });
  if (args) run("space.new", args); else run("space.new");
}

// The sidebar's side of newSpace(): the first space that wasn't there before goes into the picked folder.
export function claimNew() {
  const next = shared("space.dirs.next");
  if (!next) return;
  const fresh = spaces().find((s) => !(next.known ?? []).includes(s.id));
  if (fresh) setDir(fresh.id, next.dir);
  if (fresh || Date.now() - next.at > 15000) setShared("space.dirs.next", null);
}

// Once: the folders older versions gave spaces by themselves become ordinary ones. `placed`: space id -> folder.
export function pin(placed) {
  const d = dirs();
  const of = { ...d.of };
  for (const [id, f] of Object.entries(placed)) if (of[id] === undefined) of[id] = f;
  setShared(KEY, { list: [...new Set([...d.list, ...Object.values(of).filter(Boolean)])], of, pinned: true });
}

// Move a space to a folder ("": the top level).
export function setDir(id, name) {
  const d = dirs();
  setShared(KEY, { ...d, of: { ...d.of, [id]: name ?? "" } });
}

export function createDir(name) {
  const d = dirs();
  if (!d.list.includes(name)) setShared(KEY, { ...d, list: [...d.list, name] });
}

// Every folder: the made ones, and any a space still names.
export function dirNames() {
  const d = dirs();
  return [...new Set([...d.list, ...Object.values(d.of).filter(Boolean)])];
}

// Renaming to a folder that exists merges the two.
export function renameDir(old, name) {
  const d = dirs();
  const of = Object.fromEntries(Object.entries(d.of).map(([id, f]) => [id, f === old ? name : f]));
  setShared(KEY, { ...d, list: [...new Set(d.list.map((f) => (f === old ? name : f)))], of });
}

// Its spaces (`members`: their ids) go to the top level.
export function deleteDir(name, members) {
  const d = dirs();
  const of = { ...d.of };
  for (const id of members ?? []) of[id] = "";
  for (const [id, f] of Object.entries(of)) if (f === name) of[id] = "";
  setShared(KEY, { ...d, list: d.list.filter((f) => f !== name), of });
}

// The dialog that names a folder: a new one (taking `space` along), or `rename` an existing one.
export const askDirName = (p) => openOverlay({ mod: "space-profiles", kind: "dialog", width: 380, height: 170, props: { role: "folder-name", ...p } });
