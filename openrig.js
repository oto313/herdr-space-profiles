// OpenRig's Rig view only in the spaces you choose. OpenRig shows its views in its own herdr-app layout, "rig"
// (layouts/rig.json: your layout plus its tab strip), and a layout belongs to the whole window. So when OpenRig is
// installed (the rig layout exists), entering a space you turned OpenRig on in switches to that layout, and entering
// any other space switches back to the layout you were in before. Only a change of space switches: a layout you pick
// by hand stays until you move to another space.
// Turn it on or off for the shown space with the palette's "OpenRig in this space"; such a space shows a "rig" mark
// in the sidebar, and clicking the mark turns it off.
import { spaces, layouts, run, shared, setShared, checking } from "herdr";
import { settings } from "./lib.js";

const KEY = "space-profiles.openrig"; // { spaces: [space ids], last: the space seen last, home: the layout to come back to }
const RIG = "rig";

export const openrigInstalled = () => layouts().includes(RIG);

// The spaces OpenRig shows in. Before any choice: a space named "OpenRig", if there is one.
export function openrigSpaces() {
  const state = shared(KEY) ?? {};
  return state.spaces ?? spaces().filter((s) => s.name === "OpenRig").map((s) => s.id);
}

export function toggleOpenrig(id) {
  if (!id) return;
  const list = openrigSpaces();
  const spacesOn = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  // Forget the last space so the next tick applies the change to the shown space straight away.
  setShared(KEY, { ...(shared(KEY) ?? {}), spaces: spacesOn, last: null });
}

export class OpenRigSpace {
  init(cx) {
    if (checking()) return;
    // settings.json "openrig": { "enabled": false } turns the switching off.
    settings().then((s) => { this.on = (s.openrig ?? {}).enabled !== false; });
    cx.timer.every(300, () => this.tick());
  }

  tick() {
    if (!this.on) return; // settings not read yet, or turned off
    const names = layouts();
    if (!names.includes(RIG)) return; // OpenRig not installed in this app home
    const state = shared(KEY) ?? {};
    const active = spaces().find((s) => s.active);
    if (!active || active.id === state.last) return;
    const current = shared("layout");
    const home = current && current !== RIG ? current : state.home && names.includes(state.home) ? state.home
      : names.includes("mine") ? "mine" : "main";
    // Drop spaces that no longer exist, so the list doesn't grow forever.
    const ids = new Set(spaces().map((s) => s.id));
    const chosen = openrigSpaces().filter((id) => ids.has(id));
    setShared(KEY, { ...state, spaces: chosen, last: active.id, home });
    if (chosen.includes(active.id)) { if (current !== RIG) run("layout.switch", { name: RIG }); }
    else if (current === RIG) run("layout.switch", { name: home });
  }
}
