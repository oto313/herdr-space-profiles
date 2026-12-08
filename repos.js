// Repos of the shown ticket space's workspace (space-templates: herdr.json "worktree"), each with its
// commits on the ticket branch and its uncommitted files. Picking one points the Git and Files side
// panels (layout blocks "graph" and "files") at it by setting their props.folder; "Follow focused
// terminal" clears it again. Each repo's "VS Code" button (or cmd-enter) opens it in VS Code; the
// worktree row opens its .code-workspace file when it has one. Opened as a popup from the tab bar's Repos button.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, run, props, closeOverlay, spaces, exec, layout, checking, shared, setShared } from "herdr";
import * as fs from "fs/promises";
import { repoWorkspace, openInVsCode, isWindows, shellArgv } from "./lib.js";

const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);

// Points the layout's Git and Files panels at <folder> (null: back to following the focused terminal)
// and shows the Git panel.
function pointPanel(folder) {
  const tree = JSON.parse(JSON.stringify(layout()));
  const graph = find(tree, "graph");
  if (!graph) return false;
  for (const block of [graph, find(tree, "files")].filter(Boolean)) {
    if (folder) block.content.props = { ...(block.content.props ?? {}), folder };
    else delete block.content.props;
  }
  run("layout.set", { layout: tree });
  run("layout.select", { stack: "panel-body", child: "graph" });
  run("layout.show", { id: "panel" });
  return true;
}

// The worktree's .code-workspace file when it has one, so VS Code opens every repo with its settings.
async function openWorkspaceRow(r) {
  let target = r.dir;
  if (r.workspace) {
    const file = (await fs.readdir(r.dir).catch(() => [])).find(n => n.endsWith(".code-workspace"));
    if (file) target = `${r.dir}/${file}`;
  }
  await openInVsCode(target);
}

export class TicketRepos {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.state = "looking"; // looking | none | ready
    this.rows = [];
    this.sel = 0;
    this.current = find(layout(), "graph")?.content?.props?.folder ?? null;
    if (checking()) return;
    cx.spawn(async cx => {
      this.ws = await repoWorkspace(spaces().find(s => s.active));
      if (!this.ws) { this.state = "none"; cx.notify(); return; }
      const names = (await fs.readdir(`${this.ws}/repositories`, { withFileTypes: true }).catch(() => []))
        .filter(e => e.isDirectory()).map(e => e.name).sort((a, b) => a.localeCompare(b));
      const tail = [{ name: "workspace", dir: this.ws, workspace: true }, { name: "Follow focused terminal", dir: null }];
      // The names show at once; the counts follow.
      this.rows = [...names.map(name => ({ name, dir: `${this.ws}/repositories/${name}` })), ...tail];
      this.sel = Math.max(0, this.rows.findIndex(r => r.dir === this.current));
      this.state = "ready";
      cx.notify();
      // One program for every repo's counts (all repos at once), not two git runs per repo:
      // "<name> TAB <commits ahead of origin/HEAD> TAB <changed files>" per line.
      const script = `for d in */; do ( n=\${d%/}; a=$(git -C "$d" rev-list --count origin/HEAD..HEAD 2>/dev/null); c=$(git -C "$d" status --porcelain 2>/dev/null | wc -l); printf '%s\\t%s\\t%s\\n' "$n" "\${a:-0}" "$c" ) & done; wait`;
      const [command, ...args] = await shellArgv(script);
      const out = await exec(command, args, { cwd: `${this.ws}/repositories`, timeout: 20000 }).catch(() => null);
      const counts = {};
      for (const line of (out?.stdout ?? "").split("\n")) {
        const [name, commits, changed] = line.split("\t");
        if (name && changed !== undefined) counts[name] = { commits: Number(commits.trim()) || 0, changed: Number(changed.trim()) || 0 };
      }
      const rows = names.map(name => ({ name, dir: `${this.ws}/repositories/${name}`, commits: 0, changed: 0, ...counts[name] }));
      // The ones with work on them first, then by name; the selection stays on its row.
      rows.sort((a, b) => (b.commits + b.changed > 0) - (a.commits + a.changed > 0) || a.name.localeCompare(b.name));
      const selected = this.rows[this.sel]?.dir;
      this.rows = [...rows, ...tail];
      this.sel = Math.max(0, this.rows.findIndex(r => r.dir === selected));
      cx.notify();
    });
  }
  pick(r) {
    closeOverlay(props().overlay);
    // The layout is shared by all spaces: the tab bar (role "tabs") re-applies each space's pick when it is shown.
    const space = spaces().find(s => s.active)?.id, live = new Set(spaces().map(s => s.id));
    const picks = Object.fromEntries(Object.entries(shared("space-profiles.repos") ?? {}).filter(([id]) => live.has(id) && id !== space));
    if (space && r.dir) picks[space] = r.dir;
    setShared("space-profiles.repos", picks);
    pointPanel(r.dir);
  }
  code(r, cx) {
    if (!r?.dir) return;
    // Close the picker only once VS Code has been launched: closing it first cancels the launch.
    const overlay = props().overlay;
    cx.spawn(async () => { try { await openWorkspaceRow(r); } finally { closeOverlay(overlay); } });
  }
  render() {
    const t = theme();
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const row = (r, i) => {
      const busy = (r.commits ?? 0) + (r.changed ?? 0) > 0;
      const info = r.dir === null || r.workspace || r.commits === undefined ? "" : [r.commits ? plural(r.commits, "commit") : "", r.changed ? `${r.changed} changed` : ""].filter(Boolean).join(" · ") || "–";
      return h_flex().id(`repo-${i}`).h(28).px(9).gap(8).rounded(6).items_center().flex_none()
        .when(i === this.sel, el => el.bg(t.selected)).hover(s => s.bg(t.selected))
        .on_click(() => this.pick(r))
        .child(div().w(8).flex_none().text_color(t.accent).child(busy ? "●" : ""))
        .child(div().flex_1().min_w(0).truncate().text_color(r.dir === null ? t.muted : t.foreground).child(r.name))
        .when(r.dir !== null && r.dir === this.current, el => el.child(div().text_size(11).text_color(t.accent).child("shown")))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(info))
        .when(r.dir !== null, el => el.child(div().id(`code-${i}`).flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border)
          .text_size(10).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.code(r, cx); })
          .child("VS Code")));
    };
    const repos = this.rows.filter(r => r.dir !== null && !r.workspace);
    return v_flex().id("ticket-repos").track_focus(this.handle)
      .on_key_down((e, cx) => {
        const n = this.rows.length;
        if (!n) return;
        if (e.key === "down") this.sel = (this.sel + 1) % n;
        else if (e.key === "up") this.sel = (this.sel - 1 + n) % n;
        else if (e.keystroke === (isWindows() ? "ctrl-enter" : "cmd-enter")) return this.code(this.rows[this.sel], cx);
        else if (e.key === "enter") return this.pick(this.rows[this.sel]);
        else return;
        cx.notify();
      })
      .w_full().h(Math.min(470, 44 + Math.max(1, this.rows.length + 1) * 28)).bg(t.popover).p(5).text_size(12.8)
      .child(div().px(9).pt(4).pb(5).text_size(11).text_color(t.dim).truncate()
        .child(this.ws ? `Show in Git panel · ${this.ws.split("/").pop()} · ${isWindows() ? "Ctrl+Enter" : "⌘↩"} VS Code` : "Show in Git panel"))
      .when(this.state === "looking", el => el.child(div().px(9).py(6).text_color(t.dim).child("Reading the workspace's repos…")))
      .when(this.state === "none", el => el.child(div().px(9).py(6).text_color(t.dim).child("This space has no workspace (no repositories.yaml above its terminals).")))
      .when(this.state === "ready", el => el.child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(this.rows.map((r, i) => [i === repos.length ? div().id(`sep-${i}`).h(1).mx(4).my(4).flex_none().bg(t.border) : null, row(r, i)]).flat().filter(Boolean))));
  }
}
