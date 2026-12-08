// A space's right-click menu in the sidebar: Herdr's own items (Rename, worktrees), "Move to" (a second page
// in the same popup: the top level, every folder, New folder…), and "Move to bin" in place of Close. A space in the bin gets Restore and Delete now (the bin-delete
// dialog). A folder's heading gets Rename and Delete. Opened as a popup with props { role: "space-menu",
// target: { id, dir, dirs } } (the space, its folder, every folder) or { folder, members } (a folder and the
// ids of its spaces). ↑/↓ move, Enter runs, → opens "Move to", ← goes back, Esc closes.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, spaces, panes, exec } from "herdr";
import { binned, toBin, restore, askDelete } from "./bin.js";
import { setDir, deleteDir, askDirName } from "./dirs.js";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// [label, icon, what it does (or "move": opens that page), a line above it, a mark on the right]
function items(target, git, page) {
  const id = target?.id;
  if (target?.folder) return [
    ["Rename folder", "square-pen", () => askDirName({ rename: target.folder })],
    ["Delete folder", "x", () => deleteDir(target.folder, target.members), true],
  ];
  const dir = target?.dir ?? null;
  // The "Move to" page: where it is now is checked.
  if (page === "move") return [
    ["Move to", "chevron-left", "back"],
    ["Top level", "layers", () => setDir(id, ""), true, dir ? "" : "✓"],
    ...(target?.dirs ?? []).map((f) => [f, "folder", () => setDir(id, f), false, f === dir ? "✓" : ""]),
    ["New folder…", "folder-plus", () => askDirName({ space: id }), true],
  ];
  const worktree = (action, size) => () => openOverlay({ mod: "worktree", kind: "dialog", ...size, props: { space: id, action } });
  const small = { width: 440, height: 260 };
  if (binned()[id]) return [
    ["Restore", "archive", () => restore(id)],
    ["Delete now", "x", () => askDelete(id), true],
  ];
  return [
    ["Rename", "square-pen", () => run("space.rename", { id })],
    ...(git ? [["New worktree", "git-branch", worktree("new", small)], ["Open worktree", "git-branch", worktree("open", { width: 560, height: 480 })]] : []),
    ...(git === "linked" ? [["Remove worktree", "git-branch", worktree("remove", small)]] : []),
    ["Move to", "folder", "move", true, "›"],
    ["Move to bin", "archive", () => toBin(id)],
  ];
}

export class SpaceMenu {
  init(_props, cx) {
    this.at = 0;
    this.page = null; // "move": the folders page
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const space = spaces().find((s) => s.id === props()?.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(it, cx) {
    if (!it) return;
    if (it[2] === "move" || it[2] === "back") {
      this.page = it[2] === "move" ? "move" : null;
      this.at = this.page ? 1 : 0;
      cx.notify();
      return;
    }
    closeOverlay(props()?.overlay);
    it[2]();
  }

  render() {
    const t = theme();
    const list = items(props()?.target, this.git, this.page);
    return v_flex().id("space-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") return this.choose(list[this.at], cx);
        else if (e.key === "right" && list[this.at]?.[2] === "move") return this.choose(list[this.at], cx);
        else if ((e.key === "left" || e.key === "escape") && this.page) return this.choose(list[0], cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(list.map((it, i) => v_flex()
        .when(Boolean(it[3]), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`smi-${i}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(it, cx))
          .child(svg(`mods/workspace-chrome/${it[1]}.svg`).size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().min_w(0).truncate().when(it[2] === "back", (el) => el.text_color(t.muted)).child(it[0]))
          .when(Boolean(it[4]), (el) => el.child(div().flex_none().text_color(t.dim).child(it[4]))))));
  }
}
