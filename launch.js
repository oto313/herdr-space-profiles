// "New agent tab" (role "launch"; cmd+shift+T through the sidebar's `launch` command): a new tab in the shown space
// running bin/claude-space, the same launcher as cmd+T (the space's profile, ticket, session), with what this
// session gets changed for once.
//
// It shows the space's defaults, read the way claude-space reads them, each a checkbox:
// - MCP servers: <workspace>/mcp.json and the profile's mcp.json; ticked: the profile's herdr.json "mcp" and every
//   server of its own mcp.json.
// - Other servers, each on its own: the user's (~/.claude.json), the workspace's project ones and the claude.ai
//   connectors (~/.claude.json claudeAiMcpEverConnected). Ticked unless herdr.json "strictMcp" is set or the
//   profile's or the user's permissions.deny names it (mcp__<server>, mcp__claude_ai_<Connector>).
// - Claude in Chrome (when its extension is set up): herdr.json "chrome", else ~/.claude.json
//   claudeInChromeDefaultEnabled; a change adds --chrome or --no-chrome to the arguments.
// - Plugins: the profile's skills/ (its "<profile>-workspace" plugin) and the installed Claude plugins
//   (~/.claude/plugins/installed_plugins.json); ticked when the profile's or the user's settings turn it on.
// Only what differs from the defaults goes to claude-space (--space-mcp, --space-strict-mcp, --space-deny,
// --space-plugins, --space-skills), so with nothing changed it starts what cmd+T starts. Changed other servers: none
// ticked is strict MCP; else strict off with every unticked one denied.
//
// Below: more Claude arguments (split like a shell would; presets from settings "launch.presets" [{name, args}] and
// the ones used lately, data/space-profiles/launch-recent.json). Enter starts.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, readTextFile, writeTextFile, appHome, home, checking, spaces, terminals } from "herdr";
import * as fs from "fs/promises";
import { settings, scriptArgv, json, path } from "./lib.js";

const MAX_RECENT = 8;
const DEFAULT_PRESETS = [
  { name: "Plan mode", args: "--permission-mode plan" },
];
// The Model row: null is the profile's or Claude's own default; the others go out as --model <alias>.
const MODELS = [[null, "Default"], ["fable", "Fable"], ["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"]];
const recentFile = () => `${appHome()}/data/space-profiles/launch-recent.json`;
const parse = (s) => { try { const v = JSON.parse(s ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()) : []; } catch { return []; } };
const keys = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o) : []);
const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const exists = (p) => fs.exists(p).catch(() => false);

// Shell-like words: whitespace splits, quotes group, backslash escapes (not inside '…'). null when a quote is open.
export function splitArgs(s) {
  const out = []; let cur = "", has = false, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (c === "\\" && i + 1 < s.length) { cur += s[++i]; has = true; continue; }
    if (q === '"') { if (c === '"') q = null; else cur += c; continue; }
    if (c === "'" || c === '"') { q = c; has = true; continue; }
    if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ""; has = false; continue; }
    cur += c;
  }
  if (q) return null;
  if (has || cur) out.push(cur);
  return out;
}

// The shown space's profile and ticket, as claude-space finds them: its terminals' labels, else its name's first word.
async function spaceDefaults(workspace) {
  const space = spaces().find((s) => s.active);
  const labels = terminals().filter((t) => space && t.labels?.["herdr.space"] === space.id).map((t) => t.labels);
  let profile = labels.map((l) => l["claude.profile"]).find(Boolean) ?? null;
  const ticket = labels.map((l) => l["claude.ticket"]).find(Boolean) ?? null;
  if (!profile && workspace) {
    const first = (space?.name ?? "").toLowerCase().replace(/[·/:]/g, " ").trim().split(/\s+/)[0];
    if (first && await exists(`${workspace}/profiles/${first}`)) profile = first;
  }
  const dir = profile && workspace ? `${workspace}/profiles/${profile}` : null;
  const [herdr, pmcp, wmcp, pset, uset, inst, cj, skills] = await Promise.all([
    dir ? json(`${dir}/herdr.json`) : {}, dir ? json(`${dir}/mcp.json`) : {}, workspace ? json(`${workspace}/mcp.json`) : {},
    dir ? json(`${dir}/settings.json`) : {}, json(`${path(home())}/.claude/settings.json`),
    json(`${path(home())}/.claude/plugins/installed_plugins.json`), json(`${path(home())}/.claude.json`),
    dir ? exists(`${dir}/skills`) : false]);
  const own = keys(pmcp.mcpServers);
  const servers = [...new Set([...keys(wmcp.mcpServers), ...own])].sort();
  const mcp = new Set([...(Array.isArray(herdr.mcp) ? herdr.mcp : []), ...own].filter((m) => servers.includes(m)));
  const denied = new Set([...(pset.permissions?.deny ?? []), ...(uset.permissions?.deny ?? [])]);
  const project = await json(`${workspace}/.mcp.json`);
  const others = [
    ...keys(cj.mcpServers).map((k) => ({ id: `mcp__${k}`, title: k, kind: "user" })),
    ...[...new Set([...keys(cj.projects?.[workspace]?.mcpServers), ...keys(project.mcpServers)])]
      .filter((k) => !servers.includes(k)).map((k) => ({ id: `mcp__${k}`, title: k, kind: "project" })),
    ...(Array.isArray(cj.claudeAiMcpEverConnected) ? cj.claudeAiMcpEverConnected : []).map((n) => {
      const title = String(n).replace(/^claude\.ai /, "");
      return { id: `mcp__claude_ai_${title.replace(/[^A-Za-z0-9_-]/g, "_")}`, title, kind: "claude.ai" };
    }),
  ];
  const strict = herdr.strictMcp === true;
  const plugins = keys(inst.plugins).sort();
  const on = (k) => (pset.enabledPlugins?.[k] ?? uset.enabledPlugins?.[k]) === true;
  return {
    space: space?.name ?? "", profile, ticket, servers, mcp, strict,
    others, othersOn: new Set(strict ? [] : others.filter((o) => !denied.has(o.id)).map((o) => o.id)),
    plugins, enabled: new Set(plugins.filter(on)), skills: Boolean(skills),
    chromeReady: Boolean(cj.cachedChromeExtensionInstalled || cj.hasCompletedClaudeInChromeOnboarding),
    chrome: typeof herdr.chrome === "boolean" ? herdr.chrome : cj.claudeInChromeDefaultEnabled === true,
  };
}

export class LaunchAgent {
  init(_props, cx) {
    this.d = null;          // the space's defaults, once read
    this.mcp = new Set(); this.othersOn = new Set(); this.enabled = new Set(); this.skills = true; this.chrome = false; this.model = null;
    this.presets = DEFAULT_PRESETS;
    this.recent = [];
    this.recentRaw = null;
    this.focus = "args";
    this.args = InputState.new({ placeholder: "More arguments, e.g. --permission-mode plan" });
    for (const [name, input] of [["args", this.args]]) {
      input.on("change", (_e, cx) => cx.notify());
      input.on("submit", () => this.submit());
      input.on("focus", (_e, cx) => { this.focus = name; cx.notify(); });
    }
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.args.focus();
    cx.timer.after(300, () => { if (this.focus === "args") this.args.focus(); });
    cx.spawn(async (cx) => {
      const s = await settings();
      const [d, raw] = await Promise.all([spaceDefaults(path(s.workspace)), readTextFile(recentFile()).catch(() => null)]);
      const p = s.launch?.presets;
      if (Array.isArray(p)) this.presets = p.filter((x) => x && typeof x.args === "string").map((x) => ({ name: String(x.name ?? x.args), args: x.args }));
      this.recentRaw = raw; this.recent = parse(raw);
      this.d = d;
      this.mcp = new Set(d.mcp); this.othersOn = new Set(d.othersOn); this.enabled = new Set(d.enabled); this.skills = d.skills; this.chrome = d.chrome;
      cx.notify();
    });
  }

  // claude-space's --space-* options for what differs from the defaults.
  overrides() {
    const d = this.d, o = [];
    if (!d) return o;
    if (!same(this.mcp, d.mcp)) o.push("--space-mcp", [...this.mcp].join(","));
    if (!same(this.othersOn, d.othersOn)) {
      if (!this.othersOn.size) o.push("--space-strict-mcp", "on");
      else o.push("--space-strict-mcp", "off", "--space-deny", d.others.filter((x) => !this.othersOn.has(x.id)).map((x) => x.id).join(","));
    }
    if (!same(this.enabled, d.enabled)) o.push("--space-plugins", [...this.enabled].join(","));
    if (d.skills && this.skills !== d.skills) o.push("--space-skills", this.skills ? "on" : "off");
    if (this.chrome !== d.chrome) o.push(this.chrome ? "--chrome" : "--no-chrome");
    return o;
  }

  submit() {
    const text = this.args.value().trim(), words = splitArgs(text);
    if (!words) return;
    closeOverlay(props()?.overlay);
    if (checking()) return;
    if (text) {
      const recent = [text, ...this.recent.filter((a) => a !== text)].slice(0, MAX_RECENT);
      writeTextFile(recentFile(), JSON.stringify(recent, null, 2) + "\n", this.recentRaw).catch(() => null);
    }
    // A --model typed in the arguments wins over the Model row.
    const model = this.model && !words.some((w) => w === "--model" || w.startsWith("--model=")) ? ["--model", this.model] : [];
    scriptArgv("claude-space", ...this.overrides(), ...model, ...words).then((argv) => run("tab.new", { argv }));
  }

  toggle(set, k, cx) { if (set.has(k)) set.delete(k); else set.add(k); cx.notify(); }

  check(id, on, title, detail, changed, action, t) {
    return h_flex().id(id).h(28).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
      .hover((s) => s.bg(t.selected)).on_click((_e, cx) => action(cx))
      .child(div().size(15).flex_none().rounded(4).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
        .flex().items_center().justify_center().text_size(10.5).text_color(t.solid_foreground).child(on ? "✓" : ""))
      .child(div().flex_none().max_w(260).truncate().text_color(t.foreground).child(title))
      .when(Boolean(detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(detail)))
      .when(changed, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.accent).child("changed")));
  }

  render() {
    const t = theme(), d = this.d;
    const text = this.args.value().trim(), words = splitArgs(text), bad = words === null;
    const over = this.overrides();
    const head = (s, extra) => h_flex().pt(12).pb(4).px(8).gap(8).items_center()
      .child(div().text_size(11).font_semibold().text_color(t.dim).child(s))
      .when(Boolean(extra), (el) => el.child(div().text_size(11).text_color(t.dim).child(extra)));
    const field = (input, name) => Input.new(input).h(34).px(10).rounded(9).border_1()
      .border_color(name === "args" && bad ? t.blocked : this.focus === name ? t.accent : t.input)
      .bg(t.background).text_size(12.8).text_color(t.foreground);
    const chip = (id, s, action) => h_flex().id(id).h(24).px(9).rounded(6).items_center().flex_none().cursor_pointer()
      .border_1().border_color(t.input).bg(t.raised).text_size(11.5).text_color(t.muted)
      .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click(action).child(s);
    const button = (id, s, primary, action, disabled = false) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(disabled, (el) => el.opacity(0.4))
      .when(!disabled, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)).on_click(action))
      .child(s);
    const fill = (args) => (_e, cx) => { this.args.set_value(args); this.args.focus(); cx.notify(); };
    const known = new Set(this.presets.map((p) => p.args.trim()));
    const chips = [...this.presets.map((p) => [p.name, p.args]), ...this.recent.filter((a) => !known.has(a.trim()) && !/^--model[ =]\S+$/.test(a.trim())).map((a) => [a, a])];
    const sub = !d ? "Reading this space's defaults…"
      : d.profile ? `Profile ${d.profile}${d.ticket ? ` · ticket ${d.ticket}` : ""} · ${d.space}` : `No profile · ${d.space}`;
    const sent = [...over, ...(this.model ? ["--model", this.model] : [])];
    const preview = bad ? "A quote is not closed." : sent.length ? `Changes: ${sent.join(" ")}` : "Same as cmd+T, plus the arguments below.";

    const body = v_flex().flex_1().min_h(0).overflow_y_scrollbar().text_size(12.3);
    if (d) {
      body.child(head("MCP servers", d.profile ? null : "from the workspace"));
      for (const m of d.servers) body.child(this.check(`mcp-${m}`, this.mcp.has(m), m, null, this.mcp.has(m) !== d.mcp.has(m), (cx) => this.toggle(this.mcp, m, cx), t));
      const group = (title, list) => {
        if (!list.length) return;
        const all = list.every((x) => this.othersOn.has(x.id));
        body.child(h_flex().pt(12).pb(4).px(8).gap(8).items_center()
          .child(div().flex_1().text_size(11).font_semibold().text_color(t.dim).child(title))
          .child(div().id(`all-${title}`).text_size(11).text_color(t.accent).cursor_pointer()
            .on_click((_e, cx) => { for (const x of list) { if (all) this.othersOn.delete(x.id); else this.othersOn.add(x.id); } cx.notify(); })
            .child(all ? "none" : "all")));
        for (const x of list) body.child(this.check(`o-${x.id}`, this.othersOn.has(x.id), x.title, x.kind === "claude.ai" ? (x.title === "Atlassian Rovo" ? "Confluence, Jira" : null) : x.kind,
          this.othersOn.has(x.id) !== d.othersOn.has(x.id), (cx) => this.toggle(this.othersOn, x.id, cx), t));
      };
      group("Your servers", d.others.filter((x) => x.kind !== "claude.ai"));
      group("claude.ai connectors", d.others.filter((x) => x.kind === "claude.ai"));
      if (d.chromeReady) {
        body.child(head("Browser"));
        body.child(this.check("chrome", this.chrome, "Claude in Chrome", "--chrome", this.chrome !== d.chrome, (cx) => { this.chrome = !this.chrome; cx.notify(); }, t));
      }
      if (d.skills || d.plugins.length) body.child(head("Plugins"));
      if (d.skills) body.child(this.check("skills", this.skills, `${d.profile}-workspace`, "the profile's skills", !this.skills, (cx) => { this.skills = !this.skills; cx.notify(); }, t));
      for (const k of d.plugins) body.child(this.check(`pl-${k}`, this.enabled.has(k), k.split("@")[0], k.split("@")[1] ?? "", this.enabled.has(k) !== d.enabled.has(k), (cx) => this.toggle(this.enabled, k, cx), t));
    }

    return v_flex().id("launch-agent").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props()?.overlay); cx.stop_propagation(); } })
      .w_full().h_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("New agent tab"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(3).text_size(11.5).text_color(t.dim).truncate().child(sub))
      .child(body)
      .child(div().pt(12).pb(6).text_size(11.5).text_color(t.dim).child("Model"))
      .child(h_flex().w_full().p(3).gap(3).rounded(9).border_1().border_color(t.input).bg(t.background)
        .children(MODELS.map(([id, label]) => {
          const on = this.model === id;
          return h_flex().id(`model-${id ?? "default"}`).flex_1().h(28).rounded(7).items_center().justify_center()
            .text_size(12.3).cursor_pointer()
            .when(on, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium())
            .when(!on, (el) => el.text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground)))
            .on_click((_e, cx) => { this.model = id; cx.notify(); })
            .child(label);
        })))
      .child(div().pt(10).pb(6).text_size(11.5).text_color(t.dim).child("Arguments"))
      .child(field(this.args, "args"))
      .child(h_flex().pt(6).gap(5).flex_wrap().children(chips.map(([name, args], i) => chip(`la-chip-${i}`, name, fill(args)))))
      .child(div().pt(8).text_size(11).text_color(bad ? t.blocked : over.length ? t.accent : t.dim).truncate().child(preview))
      .child(h_flex().pt(12).gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("Click to toggle · Enter start"))
        .child(button("la-cancel", "Cancel", false, () => closeOverlay(props()?.overlay)))
        .child(button("la-start", "Start", true, () => this.submit(), bad || !d)));
  }
}
