// "+ New space" dropdown: one row per profile in <workspace>/profiles (see README.md),
// plus a blank space. A template space is named after its profile and its
// first tab runs `claude-space`, which picks the profile by the space's name.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, closeOverlay, openOverlay } from "herdr";
import * as fs from "fs/promises";
import { scriptArgv, settings, path, json } from "./lib.js";

// A profile whose herdr.json has "askTicket": true asks for a ticket ID; it ends up in the
// space name ("dev ABC-1234"), and claude-space passes it to Claude.
export class SpaceTemplates {
  init(_props, cx) {
    this.templates = null;
    this.sel = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    // Templates: the folders in <workspace>/profiles/ (workspace: ~/.config/herdr-app/data/space-profiles/settings.json). Each one's
    // herdr.json says whether the menu asks for a ticket ("askTicket") and where the space starts ("folder").
    cx.spawn(async cx => {
      try {
        const config = await settings();
        const workspace = path(config.workspace) || null;
        this.argv = await scriptArgv("claude-space");
        this.problem = workspace ? null : "Not set up: no workspace in data/space-profiles/settings.json (see this mod's AGENTS.md)";
        const names = workspace ? (await fs.readdir(`${workspace}/profiles`, { withFileTypes: true }).catch(() => []))
          .filter(e => e.isDirectory() && !e.name.startsWith(".")).map(e => e.name).sort() : [];
        this.templates = await Promise.all(names.map(async n => {
          const h = await json(`${workspace}/profiles/${n}/herdr.json`);
          return { name: n, askTicket: h.askTicket === true, folder: path(h.folder) || workspace };
        }));
        if (workspace && !names.length) this.problem = `No profiles in ${workspace}/profiles`;
      } catch { this.templates = []; }
      cx.notify();
    });
  }
  choices() {
    const argv = this.argv;
    return [...(this.templates ?? []).map(({ name: n, askTicket, folder }) => {
              const args = folder ? { argv, folder } : { argv };
              return {
              id: n, label: askTicket ? `${n}…` : n,
              go: askTicket
                ? () => openOverlay({ mod: "space-profiles", kind: "dialog", width: 560, height: 520, props: { role: "ticket-key", template: n, args } })
                : () => run("space.new", { name: n, ...args }) }; }),
            { id: "blank", label: "Blank space", go: () => run("space.new") }];
  }
  pick(c) { closeOverlay(props().overlay); c.go(); }
  row(c, i) {
    const t = theme();
    const blank = c.id === "blank";
    return h_flex().id(`tpl-${c.id}`).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(t.foreground).when(i === this.sel, el => el.bg(t.selected)).hover(s => s.bg(t.selected))
      .on_click(() => this.pick(c))
      .child(blank ? div().w(14).child("+") : svg("icons/claude.svg").size(14).text_color(t.foreground))
      .child(div().flex_1().child(c.label))
      .child(div().text_size(11).text_color(t.dim).child(blank ? "shell" : "claude"));
  }
  render() {
    const t = theme();
    const list = this.choices();
    return v_flex().w_full().h(Math.min(330, 44 + list.length * 31 + (this.problem ? 48 : 0))).bg(t.popover).p(5).text_size(12.8)
      .id("space-templates").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.sel = (this.sel + 1) % list.length;
        else if (e.key === "up") this.sel = (this.sel - 1 + list.length) % list.length;
        else if (e.key === "enter") return this.pick(list[this.sel]);
        else return;
        cx.notify();
      })
      .child(div().px(9).pt(4).pb(4).text_size(11).text_color(t.dim).child("New space from template"))
      .when(this.templates === null, el => el.child(div().px(9).py(6).text_color(t.dim).child("Loading…")))
      .when(Boolean(this.problem), el => el.child(div().px(9).py(6).text_size(11.5).text_color(t.blocked).whitespace_normal().child(this.problem)))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().children(list.map((c, i) => this.row(c, i))));
  }
}
