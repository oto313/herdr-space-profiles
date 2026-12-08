// Deleting a space from the bin (its ×, or the menu's "Delete now"): says what goes with it. A ticket space
// takes its ticket workspace along (the worktrees; bin/ticket-workspace --remove); worktrees with uncommitted
// changes are listed, and deleting them needs the red button. The sidebar does the work (shared
// "space.bin.delete"), since this dialog is gone by then. Opened with props { role: "bin-delete", id }.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, props, closeOverlay, spaces, setShared, checking } from "herdr";
import { spaceWorkspace, runScript } from "./lib.js";

// The ticket workspace only this space uses: one another space is in too stays.
export async function ownWorkspace(space) {
  if (!space || space.machine) return null;
  const ws = await spaceWorkspace(space);
  if (!ws) return null;
  for (const other of spaces()) if (other.id !== space.id && (await spaceWorkspace(other)) === ws) return null;
  return ws;
}

export class BinDelete {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.space = spaces().find((s) => s.id === props()?.id);
    this.state = "looking"; // looking | ready
    this.lines = [];
    this.ws = null;
    this.dirty = false;
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.ws = props()?.ws !== undefined ? props().ws : await ownWorkspace(this.space).catch(() => null);
      if (this.ws) {
        const r = await runScript("ticket-workspace", ["--status", this.ws], { timeout: 60000 }).catch((e) => ({ code: 1, stdout: String(e) }));
        this.lines = r.stdout.trim().split("\n");
        this.dirty = r.code !== 0;
      }
      this.state = "ready";
      cx.notify();
    });
  }

  remove() {
    if (this.state !== "ready" || !this.space) return;
    setShared("space.bin.delete", { id: this.space.id, force: this.dirty });
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme();
    const name = this.space?.name ?? "";
    const button = (id, label, kind, enabled, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(kind === "danger" ? t.blocked : kind ? t.solid : t.input).bg(kind === "danger" ? t.blocked : kind ? t.solid : t.raised)
      .text_color(kind === "danger" ? "#ffffff" : kind ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick))
      .when(!enabled, (el) => el.opacity(0.4)).child(label);
    const title = this.state === "looking" ? "Looking for uncommitted work…" : this.dirty ? "Uncommitted work" : `Delete ${name}?`;
    const detail = this.state === "looking" ? ""
      : !this.ws ? "Closes the space and ends its terminals. Nothing on disk is removed."
      : this.dirty ? `Deleting “${name}” removes these worktrees, and the uncommitted changes in them are lost. Branches with commits stay.`
      : "Closes the space and removes these worktrees. Branches with commits stay.";
    return v_flex().id("bin-delete").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); }
        // Enter never deletes uncommitted work: that takes a click.
        if (e.key === "enter" && !this.dirty) this.remove();
      })
      .size_full().min_h(0).p(18).gap(10).bg(t.popover).text_color(t.foreground).text_size(12.8)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(this.dirty ? t.blocked : t.foreground).child(title))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .when(Boolean(detail), (el) => el.child(div().text_color(t.muted).child(detail)))
      .when(this.lines.length > 0, (el) => el.child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().rounded(8).bg(t.background).p(8).gap(2)
        .font_family("JetBrains Mono").text_size(11.5)
        .children(this.lines.map((l, i) => div().id(`l${i}`).truncate()
          .text_color(l.startsWith("dirty") ? t.blocked : l.startsWith("clean") ? t.muted : t.foreground).child(l)))))
      // Buttons at the bottom: the list (or, while looking, empty room) takes what is left.
      .when(!this.lines.length, (el) => el.child(div().flex_1()))
      .child(h_flex().pt(6).gap(8).justify_end()
        .child(button("bd-cancel", "Cancel", null, true, () => closeOverlay(props().overlay)))
        .child(button("bd-delete", this.dirty ? "Delete anyway" : "Delete", this.dirty ? "danger" : "primary", this.state === "ready", () => this.remove())));
  }
}
