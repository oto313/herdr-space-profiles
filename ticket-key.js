// Ticket dialog for space-templates: asks only for the Jira key and always names the space
// "<template> <KEY>", so the launcher knows the template whatever is typed or pasted.
// Opened as a dialog with props { template, args } (args: space.new's other arguments).
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme } from "herdr";

const KEY = /[A-Za-z][A-Za-z0-9]+-[0-9]+/;

export class SpaceTicket {
  init(_props, cx) {
    this.text = "";
    this.input = InputState.new({ value: "" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); cx.notify(); });
    this.input.on("submit", () => this.submit());
    this.focused = true;
    this.input.on("focus", (_e, cx) => { this.focused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.focused = false; cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  // A pasted URL or "ABC-1234 some words" works too: only the key is used.
  key() { return this.text.match(KEY)?.[0]?.toUpperCase() ?? ""; }

  submit() {
    const p = props(), key = this.key();
    if (this.text.trim() && !key) return; // something typed that holds no key: keep the dialog open
    closeOverlay(p.overlay);
    run("space.new", { ...(p.args ?? {}), name: key ? `${p.template} ${key}` : p.template });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const key = this.key(), bad = this.text.trim() && !key;
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("space-ticket").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(`New ${p.template} space`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(16).pb(7).text_size(11.5).text_color(t.dim).child("Jira ticket"))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1()
        .border_color(bad ? t.blocked : this.focused ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(div().pt(6).text_size(11.5).text_color(bad ? t.blocked : t.dim)
        .child(bad ? "No ticket key in that (like ABC-1234)." : key ? `Space: ${p.template} ${key}` : `e.g. ABC-1234 or a Jira link. Empty: a ${p.template} space without a ticket.`))
      .child(h_flex().pt(20).gap(8).justify_end()
        .child(button("st-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(button("st-create", "Create", true, () => this.submit())));
  }
}
