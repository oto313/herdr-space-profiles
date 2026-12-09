// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind (a ticket space: its Jira key instead). Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu. Spaces sit in folders (dirs.js; picked in the new-space menu): drag a space onto a folder or a row in
// it to move it there, onto a top-level row to take it out; drag a folder's heading to move the folder. A
// folder folds from its heading, a checkout with worktree spaces under it from its chevron.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, terminals, agents, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, notify, home } from "herdr";
import { openrigInstalled, openrigSpaces, toggleOpenrig } from "./openrig.js";
import { binned, restore, ago, askDelete, BIN_DAYS } from "./bin.js";
import { settings, runScript, scriptArgv, isWindows, promptLine, endProcess, endLauncherClaude } from "./lib.js";
import { ownWorkspace } from "./bin-delete.js";
import { homeSpace, ensureHome, progressTab } from "./home.js";
import { dirs, dirOf, setDir, askDirName, claimNew, pin } from "./dirs.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
const SPINNER = "mods/workspace-chrome/spinner.svg";
const agentWorking = (spaceId) => agents().some((a) => a.space === spaceId && a.status === "working");

export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export class Spaces {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null; // the row a drag started on: { id, unit, kid, header, dir, machine, n }
    this.over = null; // the row it is over, when dropping there would move it: { id, unit, kind } (kind: see plan)
    this.units = []; // every space in list order, with the group it is in
    this.want = null; // the order a drop asked for, until the app shows it
    try { this.closed = new Set(JSON.parse(localStorage.getItem("spaces.folded") ?? "[]").map((u) => u.replace(/^tpl:/, "dir:"))); } catch { this.closed = new Set(); }
    this.binRows = []; // the spaces in the bin, drawn under the list
    this.binOpen = false; // the bin starts folded
    this.binDays = null; // days a space stays in the bin (settings "bin.days"); null until read
    this.swept = 0; // when the bin was last looked through for spaces past their days
    this.tended = 0; // when the bin's chats were last looked at
    this.discarding = new Set(); // spaces being deleted from the bin right now
    this.tending = new Set(); // spaces being parked and terminals being resumed right now
    this.parkTried = {}; // terminal → when its chat was last stopped (or tried), for the bin
    settings().then((s) => { const d = Number(s.bin?.days ?? BIN_DAYS); this.binDays = Number.isFinite(d) && d >= 0 ? d : BIN_DAYS; });
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  // Close the shown tab (cmd+W, the tab's ×). A space's last tab can't go without the space, so a fresh
  // shell tab takes its place first, carrying the labels that keep the space in its group and let the next
  // Claude tab (cmd+T) find its profile and ticket.
  closeTab() {
    const space = spaces().find((s) => s.active), tab = space?.tabs?.find((c) => c.active);
    if (!tab) return;
    if (space.tabs.length > 1) return run("tab.close", { id: tab.id });
    if (this.closing) return;
    const keep = {};
    for (const term of terminals()) {
      const l = term.labels ?? {};
      if (l["herdr.space"] !== space.id.split("/").pop()) continue;
      for (const k of ["claude.profile", "claude.ticket", "claude.custom"]) if (l[k]) keep[k] ??= l[k];
    }
    this.closing = { space: space.id, tab: tab.id, keep, at: Date.now() };
    run("tab.new", { space: space.id });
    this.finishClose();
  }

  // The shown pane (cmd+shift+W): the tab's only pane goes the way of its tab.
  closePane() {
    const tab = spaces().find((s) => s.active)?.tabs?.find((c) => c.active);
    if (tab && panes().filter((p) => p.tab === tab.id).length <= 1) this.closeTab();
    else run("pane.close");
  }

  // Once the new tab is there: label its terminal, then close the old tab. Given up after a few seconds
  // (the tab then stays, and so does the space).
  finishClose() {
    const c = this.closing;
    if (!c) return;
    const space = spaces().find((s) => s.id === c.space);
    const fresh = space?.tabs?.find((t) => t.id !== c.tab);
    if (!space || Date.now() - c.at > 4000) { this.closing = null; return; }
    if (!fresh) return;
    this.closing = null;
    const labels = Object.entries(c.keep).map(([k, v]) => `${k}=${v}`);
    if (labels.length) for (const p of panes()) if (p.tab === fresh.id && p.terminal) hc(["label", p.terminal, ...labels]).catch(() => null);
    run("tab.close", { id: c.tab });
  }

  // Spaces past their days in the bin are deleted (not while an agent in one still works). One whose
  // ticket workspace has uncommitted work waits for the person instead, looked at again every half hour.
  // Entries of spaces already gone are dropped once they are that old too.
  sweep(now) {
    // The dialog's go-ahead (bin-delete.js), done here because the dialog is gone by now.
    const asked = shared("space.bin.delete");
    if (asked) {
      setShared("space.bin.delete", null);
      this.discard(asked.id, { force: !!asked.force });
    }
    if (this.binDays === null || now - this.swept < 60000) return;
    this.swept = now;
    if (!this.binDays) return;
    const bin = binned(), sp = spaces();
    const old = Object.keys(bin).filter((id) => typeof bin[id]?.at === "number" && now - bin[id].at > this.binDays * 86400000);
    for (const id of old) {
      if (!sp.some((s) => s.id === id)) restore(id);
      else if (!agentWorking(id) && !(bin[id].dirty && now - bin[id].dirty < 1800000)) this.discard(id, { auto: true });
    }
  }

  // Delete a binned space: close it and, for a ticket space, remove its ticket workspace (the worktrees;
  // branches with commits stay); by hand in a visible tab, by the bin in the background. Uncommitted work there stops it unless `force` (the dialog's red button):
  // the space stays in the bin, marked, until the person deletes it there.
  async discard(id, { force = false, auto = false } = {}) {
    if (this.discarding.has(id)) return;
    this.discarding.add(id);
    try {
      const space = spaces().find((s) => s.id === id);
      if (!space) return restore(id);
      const ws = await ownWorkspace(space).catch(() => null);
      if (ws && !force) {
        const r = await runScript("ticket-workspace", ["--status", ws], { timeout: 60000 }).catch(() => ({ code: 1 }));
        if (r.code !== 0) {
          const bin = binned();
          if (bin[id]) {
            if (!bin[id].dirty) notify({ title: "Not deleted: uncommitted work", body: `${space.name} stays in the bin. Delete it there to approve losing the changes.`, level: "warning" });
            setShared("space.bin", { ...bin, [id]: { ...bin[id], dirty: Date.now() } });
          }
          return;
        }
      }
      // Close the space first, so nothing is still writing in the folders being removed.
      run("space.close", { id, confirmed: true });
      restore(id);
      if (!ws) return;
      const name = ws.split("/").pop();
      // Deleted by hand: the removal runs in a tab of the home space (home.js; else the shown one), so its progress
      // shows (the tab stays, a shell, when it is done). The bin's own deletions stay out of sight and say how it went in a notification.
      if (!auto) {
        progressTab(`Removing ${name}`, await scriptArgv("ticket-workspace", "--remove", ...(force ? ["--force"] : []), ws));
        return;
      }
      const r = await runScript("ticket-workspace", ["--remove", ...(force ? ["--force"] : []), ws], { timeout: 300000 }).catch((e) => ({ code: 1, stdout: String(e) }));
      if (r.code === 0) notify({ title: auto ? "Bin: ticket workspace removed" : "Ticket workspace removed", body: `${name}: worktrees removed, branches with commits kept.`, level: "success" });
      else notify({ title: "Ticket workspace not removed", body: `${name}: ${r.stdout.trim().split("\n").pop()}`, level: "error" });
    } finally {
      this.discarding.delete(id);
    }
  }

  // A space going into the bin stops its Claude chats, so they hold no memory there; coming out, they
  // resume. Only chats the launcher started (bin/claude-space: their terminal carries the session id in a
  // claude.session label) on this computer. A stopped one keeps its id in claude.parked and its terminal
  // a shell; a Claude started by hand in a shell is left running.
  tend(now) {
    if (now - this.tended < 1000) return;
    this.tended = now;
    const bin = binned(), sp = spaces(), terms = terminals();
    // Every chat still running in a binned space is stopped, until none is: one restarted while it sat there
    // (a core restart brings a terminal back with plain `claude --resume`) included. A terminal that can't be
    // stopped is tried again once a minute.
    for (const s of sp) {
      if (!bin[s.id] || s.machine || this.tending.has(s.id)) continue;
      const mine = terms.filter((t) => t.labels?.["herdr.space"] === s.id && t.labels["claude.session"]
        && now - (this.parkTried[t.address] ?? 0) > 60000);
      if (!mine.length) continue;
      this.tending.add(s.id);
      for (const t of mine) this.parkTried[t.address] = now;
      Promise.all(mine.map((t) => this.park(t.address).catch(() => null))).then(() => this.tending.delete(s.id));
    }
    for (const t of terms) {
      const l = t.labels ?? {}, session = l["claude.parked"];
      if (!session || !l["herdr.space"] || bin[l["herdr.space"]] || this.tending.has(t.address)) continue;
      if (!sp.some((s) => s.id === l["herdr.space"])) continue;
      this.tending.add(t.address);
      // The launcher, typed at the terminal's shell, resumes the session its claude.session label names. On
      // Windows park ended claude hard (taskkill), so the terminal still shows the status claude last reported;
      // when that was "blocked" (a permission prompt), hc send would refuse to type without --force.
      hc(["label", t.address, `claude.session=${session}`, "claude.parked="])
        .then(() => promptLine(t.address, "claude-space"))
        .then((line) => hc(["send", ...(isWindows() ? ["--force"] : []), t.address, line]))
        .catch(() => null)
        .then(() => this.tending.delete(t.address));
    }
  }

  // Stop one terminal's chat: remember its session (claude.parked), then end claude. Under the launcher, claude is
  // its child: the launcher goes on to clear claude.session and leave the terminal's shell. A claude running on its
  // own (a terminal a core restart brought back) is ended itself, and its claude.session cleared here, so the shell
  // that follows doesn't start it again.
  async park(address) {
    const got = await hc(["get", address, "--json"]);
    if (got.code !== 0) return;
    const info = JSON.parse(got.stdout), session = info.labels?.["claude.session"], fg = info.foreground;
    if (!session || !fg?.pid) return;
    const argv = fg.argv ?? [];
    const launcher = argv.some((a) => /[\/\\]claude-space$/.test(a));
    // Windows names it claude.exe.
    const bare = !launcher && /(^|[\/\\])claude(\.exe)?$/i.test(argv[0] ?? "");
    if (!launcher && !bare) return;
    await hc(["label", address, `claude.parked=${session}`, ...(bare ? ["claude.session="] : [])]);
    const killed = await (launcher ? endLauncherClaude(fg.pid) : endProcess(fg.pid)).catch(() => null);
    if (killed?.code !== 0) await hc(["label", address, "claude.parked=", ...(bare ? [`claude.session=${session}`] : [])]);
  }

  checkNew(cx) {
    this.finishClose();
    if (Date.now() - (this.homeChecked ?? 0) > 10000) { this.homeChecked = Date.now(); ensureHome().catch(() => null); }
    this.sweep(Date.now());
    this.tend(Date.now());
    claimNew();
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now) || this.want) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w, r) {
    // A popup is as tall as its items; height is only the most.
    const target = r?.header ? { folder: r.dir, members: this.units.filter((u) => u.unit === r.unit).map((u) => u.id) }
      : { id: w.id, dir: r?.dir ?? null, dirs: this.dirNames ?? [] };
    openOverlay({ mod: "space-profiles", kind: "popup", width: 220, height: 460, props: { role: "space-menu", target } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // The template of each space started from one (space-templates): the claude.profile label its
  // terminals carry, and whether it is a ticket space (a claude.ticket label too). The new-space menu's
  // "Custom…" spaces (a claude.custom label, no profile) all go under a "Custom" heading, like ticket spaces.
  // So do the herdr-bots mod's spaces, one per bot (a live herdr-bots.bot label), under "Bots".
  templates() {
    const out = {};
    for (const term of terminals()) {
      const l = term.labels ?? {}, id = l["herdr.space"];
      const bot = l["herdr-bots.bot"] && term.state !== "finished";
      if (!id || !(l["claude.profile"] || l["claude.custom"] || bot)) continue;
      out[id] ??= { name: l["claude.profile"] || (bot ? "Bots" : "Custom"), ticket: false };
      if (l["claude.ticket"] || !l["claude.profile"]) out[id].ticket = true;
      if (l["claude.ticket"]) out[id].key ??= l["claude.ticket"];
    }
    return out;
  }

  // Spaces in order: each folder's under its heading (dirs.js), then, at the top level, each worktree space
  // under its main checkout's. Folders without spaces come last.
  // Each row carries its group (`unit`); rows under a group's top row are `kid`s, hidden while it is folded.
  ordered(collapsed) {
    const sp = spaces(), ps = panes(), tpl = this.templates();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    // Spaces in the bin leave their groups: they go last, and are drawn in the bin under the list.
    const bin = binned();
    const all = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null, tpl: tpl[w.id]?.name ?? null, ticket: !!tpl[w.id]?.ticket, key: tpl[w.id]?.key ?? null }));
    let d = dirs();
    // Older versions put a ticket, "Custom" or bot space in a folder by what started it: keep those where they are.
    if (!d.pinned && all.length) {
      pin(Object.fromEntries(all.filter((r) => r.ticket && r.tpl).map((r) => [r.w.id, r.tpl])));
      d = dirs();
    }
    // The home space (home.js) leads the list.
    const hid = homeSpace();
    const list = all.filter((r) => !bin[r.w.id]).map((r) => ({ ...r, dir: dirOf(d, r.w.id) }))
      .sort((a, b) => (b.w.id === hid) - (a.w.id === hid));
    const away = all.filter((r) => bin[r.w.id]).map((r) => ({ ...r, tree: null, unit: "bin", kid: true, at: bin[r.w.id].at, dirty: !!bin[r.w.id].dirty }));
    // A space moved to the top level by hand stays out from under its checkout too.
    const mains = new Set(list.filter((r) => !r.dir && r.g && !r.g.linked && !r.tpl).map((r) => r.g.repo));
    const nested = (r) => !r.dir && !r.tpl && r.g?.linked && mains.has(r.g.repo) && d.of[r.w.id] === undefined;
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    const grouped = new Set(); // folders already listed
    const heading = (dir, n, machine) => ({ w: { id: `dir-${dir}`, machine, active: false }, header: dir, dir, unit: `dir:${dir}`, kids: n });
    for (const r of list) {
      if (nested(r)) continue;
      if (r.dir) {
        if (grouped.has(r.dir)) continue;
        grouped.add(r.dir);
        const kids = list.filter((k) => k.dir === r.dir);
        out.push(heading(r.dir, kids.length, r.w.machine ?? null));
        kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─", unit: `dir:${r.dir}`, kid: true }));
        continue;
      }
      const unit = `sp:${r.w.id}`;
      const main = r.g && !r.g.linked && !placed.has(r.g.repo);
      if (main) placed.add(r.g.repo);
      const kids = main ? list.filter((k) => nested(k) && k.g.repo === r.g.repo) : [];
      out.push({ ...r, tree: null, unit, kids: kids.length });
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─", unit, kid: true }));
    }
    const empty = d.list.filter((f) => !grouped.has(f));
    this.dirNames = [...grouped, ...empty];
    empty.forEach((f) => out.push(heading(f, 0, null)));
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    this.binRows = away.filter(r => this.shown.has(r.w.id));
    const spaced = [...out.filter(r => !r.header), ...away];
    const target = spaced.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    this.units = spaced.map(r => ({ id: r.w.id, unit: r.unit }));
    // A drop's moves arrive one by one: the order in between isn't put back into groups.
    if (this.want && (Date.now() - this.want.at > 1500
      || (this.want.ids.length === order.length && this.want.ids.every((id, i) => id === order[i])))) this.want = null;
    if (this.want) {
    } else if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < spaced.length; i++) {
        const from = order.indexOf(spaced[i].w.id);
        if (from === i) continue;
        run("space.move", { id: spaced[i].w.id, index: i + 1 });
        moved.add(spaced[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    const visible = out.filter(r => r.header || this.shown.has(r.w.id));
    // The rail has no room for a chevron: it shows every space.
    const rows = collapsed ? visible : visible.filter(r => !(r.kid && this.closed.has(r.unit))).map(r => {
      if (r.kid || !r.kids || !this.closed.has(r.unit)) return r;
      // A folded group's top row stands in for what it hides: the shown space, a working agent.
      const hidden = out.filter(k => k.kid && k.unit === r.unit);
      return { ...r, folded: true, holds: hidden.some(k => k.w.active), working: hidden.some(k => agentWorking(k.w.id)) };
    });
    return rows.map((r, n) => ({ ...r, n, last: rows[n + 1]?.unit !== r.unit }));
  }

  fold(unit, cx) {
    const known = new Set(this.units.map(u => u.unit));
    this.closed.has(unit) ? this.closed.delete(unit) : this.closed.add(unit);
    this.closed = new Set([...this.closed].filter(u => known.has(u)));
    localStorage.setItem("spaces.folded", JSON.stringify([...this.closed]));
    cx.notify();
  }

  // Put the spaces in this order. Simulated so later indexes include earlier moves.
  reorder(target) {
    const order = spaces().map(s => s.id);
    if (target.length !== order.length || target.some(id => !order.includes(id))) return;
    this.want = { ids: target, at: Date.now() };
    for (let i = 0; i < target.length; i++) {
      const from = order.indexOf(target[i]);
      if (from === i) continue;
      run("space.move", { id: target[i], index: i + 1 });
      order.splice(i, 0, order.splice(from, 1)[0]);
    }
  }

  // What dropping the pressed row `p` on row `r` would do, or null:
  //   "into"     a space goes into r's folder (r: the folder's heading, or a row in it, then at that place)
  //   "reorder"  a space takes another's place in its folder, or under its checkout
  //   "out"      a space leaves its folder for the top level, beside r
  //   "unit"     a folder, or a top-level space with what is under it, goes before or after r's
  plan(p, r) {
    if (!p || p.id === r.w.id || p.machine !== (r.w.machine ?? null)) return null;
    if (p.header) return r.unit !== p.unit ? "unit" : null;
    if (r.header) return r.dir !== p.dir ? "into" : null;
    if (r.dir) return r.dir === p.dir ? "reorder" : "into";
    // A worktree space listed under its checkout stays there, unless it goes into a folder.
    if (p.kid && !p.dir) return r.kid && r.unit === p.unit ? "reorder" : null;
    if (p.dir) return "out";
    return r.unit !== p.unit ? "unit" : null;
  }

  // Do what plan() said. The line showed where: after r when r is below, before it when above.
  drop(p, r, kind) {
    const ids = this.units.map(u => u.id);
    const unitOf = Object.fromEntries(this.units.map(u => [u.id, u.unit]));
    if (kind === "into" && r.header) {
      // Onto a folder's heading: after its last space.
      setDir(p.id, r.dir);
      const rest = ids.filter(id => id !== p.id);
      const first = rest.findIndex(id => unitOf[id] === r.unit);
      if (first === -1) return;
      rest.splice(first + rest.filter(id => unitOf[id] === r.unit).length, 0, p.id);
      return this.reorder(rest);
    }
    if (kind === "into" || kind === "reorder") {
      if (kind === "into") setDir(p.id, r.dir);
      const from = ids.indexOf(p.id), to = ids.indexOf(r.w.id);
      if (from === -1 || to === -1) return;
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      return this.reorder(ids);
    }
    if (kind === "out") setDir(p.id, "");
    const members = kind === "out" ? [p.id] : ids.filter(id => unitOf[id] === p.unit);
    const rest = ids.filter(id => !members.includes(id));
    const down = ids.indexOf(members[0]) < ids.findIndex(id => unitOf[id] === r.unit);
    const first = rest.findIndex(id => unitOf[id] === r.unit);
    if (!members.length || first === -1) return;
    const after = first + rest.filter(id => unitOf[id] === r.unit).length;
    rest.splice(down ? after : first, 0, ...members);
    this.reorder(rest);
  }

  // Press, drag and drop on a row or a heading. `click`: what a press without a drag does.
  draggable(el, r, t, click) {
    const p = this.pressed, o = this.over, id = r.w.id;
    const whole = p && (p.header || !p.kid); // a folder, or a top-level space: what is under it moves along
    const mine = p && (whole ? p.unit === r.unit : p.id === id);
    // The line where it would land: on the row for a space, around the whole folder or checkout for one of
    // those. A folder's heading lights up instead when the space would go into it.
    const down = p && p.n < r.n;
    const around = o?.kind === "unit" || o?.kind === "out";
    const edge = !p || !o?.kind || mine ? null
      : around ? (o.unit !== r.unit ? null : down ? (r.last ? "bottom" : null) : (r.kid ? null : "top"))
      : o.id !== id || r.header ? null : down ? "bottom" : "top";
    return el
      .when(o?.kind === "into" && o.id === id && Boolean(r.header), (el) => el.bg(t.selected))
      .when(Boolean(mine) && o?.id !== p.id, (el) => el.opacity(0.5))
      .when(Boolean(edge), (el) => el.child(div().absolute().left(0).right(0).h(2).bg(t.accent)
        .when(edge === "bottom", line => line.bottom(0))
        .when(edge === "top", line => line.top(0))))
      .on_mouse_down("left", () => {
        this.pressed = { id, unit: r.unit, kid: !!r.kid, header: !!r.header, dir: r.dir ?? null, machine: r.w.machine ?? null, n: r.n };
        this.over = { id, unit: r.unit, kind: null };
      })
      .on_mouse_move((_e, cx) => {
        const p = this.pressed;
        if (!p) return;
        const over = { id, unit: r.unit, kind: this.plan(p, r) };
        if (this.over?.id !== over.id) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const p = this.pressed, o = this.over;
        this.pressed = null;
        this.over = null;
        if (p?.id === id) click(cx);
        else if (p && o?.id === id && o.kind) this.drop(p, r, o.kind);
        cx.notify();
      });
  }

  // The bin, under the list: folded to one line until clicked. Its chats are stopped (see tend); a click shows a space,
  // Restore puts it back in the list, × closes it for good (Herdr asks first).
  bin(t, collapsed) {
    const rows = this.binRows;
    if (!rows.length) return null;
    const holds = rows.some((r) => r.w.active);
    const days = this.binDays ? `Chats here are stopped and resume on Restore. Spaces close for good after ${this.binDays} days.` : "Chats here are stopped and resume on Restore.";
    if (collapsed) return railCell(h_flex().id("space-bin").w(RAIL_CELL).h(26).mb(6).rounded(6).justify_center().items_center()
      .text_color(t.dim).when(holds, (el) => el.bg(t.selected)).tooltip(`Bin: ${rows.length}. Widen the sidebar to open it.`)
      .child(svg("mods/workspace-chrome/archive.svg").size(13)));
    const button = (id, label, tip, go) => div().id(id).flex_none().px(5).py(1).rounded(4).text_size(11).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); go(); cx.notify(); })
      .child(label);
    const head = h_flex().id("space-bin").h(28).flex_none().px(8).gap(9).items_center().rounded(8).text_color(t.dim)
      .when(holds && !this.binOpen, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover)).tooltip(days)
      .on_click((_e, cx) => { this.binOpen = !this.binOpen; cx.notify(); })
      .child(h_flex().size(18).flex_none().items_center().justify_center().child(svg("mods/workspace-chrome/archive.svg").size(13)))
      .child(div().flex_1().min_w(0).truncate().child("Bin"))
      .when(rows.some((r) => r.dirty), (el) => el.child(div().size(6).rounded(3).flex_none().bg(t.blocked)))
      .when(rows.some((r) => agentWorking(r.w.id)), (el) => el.child(svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900)))
      .child(div().text_size(11.5).child(String(rows.length)))
      .child(svg(`mods/workspace-chrome/chevron-${this.binOpen ? "down" : "right"}.svg`).size(11).flex_none());
    const row = (r) => h_flex().id(`bin-${r.w.id}`).h(28).flex_none().pl(35).pr(4).gap(6).items_center().rounded(8)
      .when(r.w.active, (el) => el.bg(t.selected))
      .when(!r.w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: r.w.id }))
      .on_mouse_down("right", () => this.menu(r.w))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(r.w.name))
      .when(agentWorking(r.w.id), (el) => el.child(svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900)))
      .when(r.dirty, (el) => el.child(div().id(`bin-dirty-${r.w.id}`).flex_none().text_size(11).text_color(t.blocked)
        .tooltip("Uncommitted work in its worktrees: not deleted on its own. × shows it and deletes it if you say so.").child("uncommitted")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(r.at)))
      .child(button(`bin-restore-${r.w.id}`, "Restore", "Back to the list", () => restore(r.w.id)))
      .child(button(`bin-delete-${r.w.id}`, "×", "Close it for good and end its terminals", () => askDelete(r.w.id)));
    return v_flex().flex_none().px(8).pt(4).pb(6).border_t_1().border_color(t.border)
      .child(head)
      .when(this.binOpen, (el) => el.child(v_flex().id("space-bin-list").max_h(168).overflow_y_scrollbar().children(rows.map(row))));
  }

  // The fold mark at a group's top row: how many it hides when folded, and a chevron.
  chevron(r, t) {
    return h_flex().flex_none().gap(4).items_center().text_size(11.5).text_color(t.dim)
      .when(Boolean(r.folded) || Boolean(r.header), el => el.child(String(r.kids)))
      .child(svg(`mods/workspace-chrome/chevron-${r.folded ? "right" : "down"}.svg`).size(11).flex_none());
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered(collapsed);
    const draw = (r) => (r.header ? this.heading(r, t, collapsed) : collapsed ? this.compact(r, t) : this.row(r, t));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active || r.holds);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active || r.holds);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  // ticket-panel's summary of the space's open PRs: a dot in its worst CI color, red ring on conflict/changes requested.
  ticketDot(w, t) {
    const prs = ((shared("ticket.data") ?? {})[w.id]?.prs ?? []).filter((r) => r.pr?.state === "OPEN");
    if (!prs.length) return div();
    const ci = prs.some((r) => r.pr.ci === "failure") ? "failure" : prs.some((r) => r.pr.ci === "pending") ? "pending" : prs.some((r) => r.pr.ci === "success") ? "success" : "none";
    const bad = prs.some((r) => r.pr.conflict || r.pr.review === "CHANGES");
    const color = { failure: t.blocked, pending: t.working, success: t.ansi2 }[ci] ?? t.dim;
    return div().flex_none().size(8).rounded(4).bg(color).when(bad, (el) => el.border_1().border_color(t.blocked));
  }

  row(r, t) {
    const { w, g, tree } = r;
    const on = w.active || r.holds;
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    return this.draggable(v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover))), r, t, () => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w, r))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))
          // A ticket space says its ticket, not its repo and branch (both are named after the ticket anyway).
          .child(r.key ? h_flex().flex_1().justify_end().text_size(11.5).text_color(t.dim).child(div().flex_none().child(r.key))
            : g ? this.gitTail(g, tree, w.name, t) : div().flex_1())
          .when(agentWorking(w.id) || Boolean(r.working), el => el.child(svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900)))
          .when(openrigInstalled() && openrigSpaces().includes(w.id), el => el.child(
            div().id(`openrig-${w.id}`).flex_none().px(5).rounded(4).text_size(10.5).bg(t.chrome).text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_mouse_up("left", (_e, cx) => { cx.stop_propagation(); this.pressed = null; this.over = null; toggleOpenrig(w.id); })
              .child("rig")))
          .child(this.ticketDot(w, t))
          .when(Boolean(r.kids), el => el.child(
            div().id(`fold-${w.id}`).flex_none().px(3).py(4).rounded(4).hover((s) => s.bg(t.hover))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_mouse_up("left", (_e, cx) => { cx.stop_propagation(); this.pressed = null; this.over = null; this.fold(r.unit, cx); })
              .child(this.chevron(r, t)))),
      );
  }

  // A folder's heading: its avatar and name, and how many spaces it holds.
  heading(r, t, collapsed) {
    const { w, header } = r;
    if (collapsed) return railCell(div().id(w.id).w(RAIL_CELL).h(10).flex().items_center().justify_center()
      .child(div().w(14).h(1).bg(t.border)));
    const color = MARK[["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"][[...header].reduce((a, c) => a + c.charCodeAt(0), 0) % 6]];
    return this.draggable(h_flex().relative().id(w.id).px(8).h(rowHeight({})).flex_none().gap(9).items_center().rounded(8)
      .when(Boolean(r.holds), (el) => el.bg(t.selected))
      .when(!r.holds, (el) => el.hover((s) => s.bg(t.hover))), r, t, (cx) => this.fold(r.unit, cx))
      .on_mouse_down("right", () => this.menu(w, r))
      .child(h_flex().size(18).flex_none().rounded(5).bg(color).items_center().justify_center()
        .text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(header)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(header))
      .when(Boolean(r.working), el => el.child(svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900)))
      .child(this.chevron(r, t));
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(agentWorking(w.id)
        ? div().absolute().right(3).child(svg(SPINNER).size(9).text_color(t.working).spin(900))
        : div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        .child(h_flex().flex_none().when(collapsed, el => el.flex_col())
          .when(!collapsed, el => el.child(div().id("space-new-folder").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip("New folder").on_click(() => askDirName({})).child(svg("mods/workspace-chrome/folder-plus.svg").size(14))))
          .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip("New space").on_click(() => openOverlay({ mod: "space-profiles", kind: "popup", width: 240, height: 400 })).child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.over = null; cx.notify(); })
        .children(list))
      .when(Boolean(this.binRows.length), (el) => el.child(this.bin(t, collapsed)));
  }
}
