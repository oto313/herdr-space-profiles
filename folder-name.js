// Names a folder of the spaces list. props { role: "folder-name", rename?: its current name, space?: the id of a
// space to put in the new folder }. Enter saves, Esc closes.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, checking } from "herdr";
import { createDir, renameDir, setDir } from "./dirs.js";

export class FolderName {
  init(_props, cx) {
    this.old = props()?.rename ?? "";
    this.input = InputState.new({ value: this.old });
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("submit", () => this.submit());
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
  }

  submit() {
    const name = this.input.value().trim();
    if (!name) return;
    if (this.old) { if (name !== this.old) renameDir(this.old, name); }
    else {
      createDir(name);
      if (props()?.space) setDir(props().space, name);
    }
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme(), ok = Boolean(this.input.value().trim());
    const button = (id, text, primary, action, disabled = false) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(disabled, (el) => el.opacity(0.4))
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .child(text);
    return v_flex().id("folder-name").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().h_full().p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(this.old ? "Rename folder" : "New folder"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(h_flex().gap(8).justify_end()
        .child(button("fn-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("fn-save", this.old ? "Rename" : "Create", true, () => this.submit(), !ok)));
  }
}
