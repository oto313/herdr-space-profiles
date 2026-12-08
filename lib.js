// What the views share: the person's settings, where ticket workspaces live, and running the bin/ scripts
// and the system's opener, clipboard and editor on macOS, Linux and Windows.
import { appHome, home, exec, readTextFile, panes, terminals, window } from "herdr";
import * as fs from "fs/promises";

export const isWindows = () => window()?.platform === "windows";
const isLinux = () => window()?.platform === "linux";

// Forward slashes, "~" expanded, no trailing slash: Windows hands out C:\… paths, the code compares C:/….
export const path = (p) => (p ?? "").trim().replace(/\\/g, "/").replace(/^~(?=\/|$)/, home().replace(/\\/g, "/")).replace(/\/$/, "");
export const json = async (f) => { try { return JSON.parse((await readTextFile(f)) ?? "null") ?? {}; } catch { return {}; } };
export const settings = () => json(`${appHome()}/data/space-profiles/settings.json`);
const isAbsolute = (p) => /^([\/~]|[A-Za-z]:[\\/])/.test(p);

// Where ticket workspaces live: each profile's herdr.json "worktree" (true: <folder>/worktrees).
export async function worktreeDirs() {
  const workspace = path((await settings()).workspace);
  if (!workspace) return [];
  const dirs = new Set();
  for (const n of await fs.readdir(`${workspace}/profiles`).catch(() => [])) {
    const h = await json(`${workspace}/profiles/${n}/herdr.json`);
    const folder = path(h.folder) || workspace;
    if (h.worktree === true) dirs.add(`${folder}/worktrees`);
    else if (typeof h.worktree === "string" && h.worktree) dirs.add(isAbsolute(h.worktree) ? path(h.worktree) : `${folder}/${h.worktree}`);
  }
  return [...dirs];
}

// A space's ticket workspace, <worktrees>/<KEY>-<slug>, or null: first by the ticket its terminals are labelled
// with (claude.ticket), the one thing that says which ticket the space is for; else the one its terminals are in
// (a terminal can sit in another ticket's workspace).
export async function spaceWorkspace(space) {
  const dirs = await worktreeDirs(), tabs = new Set((space?.tabs ?? []).map((t) => t.id));
  const key = terminals().filter((t) => space && t.labels?.["herdr.space"] === space.id).map((t) => t.labels["claude.ticket"]).find(Boolean);
  if (key) for (const d of dirs) {
    const hit = (await fs.readdir(d).catch(() => [])).filter((n) => n.startsWith(`${key}-`));
    if (hit.length === 1) return `${d}/${hit[0]}`;
  }
  for (const p of panes().filter((p) => tabs.has(p.tab) && p.cwd)) {
    const cwd = path(p.cwd), d = dirs.find((d) => cwd.startsWith(d + "/"));
    if (d) return `${d}/${cwd.slice(d.length + 1).split("/")[0]}`;
  }
  return null;
}

// The workspace the Repo: picker lists for a space: its ticket worktree, else the nearest folder at or above
// one of its terminals' folders that holds a repositories.yaml. Only for showing repos: teardown and the bin
// delete what spaceWorkspace finds, never this.
export async function repoWorkspace(space) {
  const ws = await spaceWorkspace(space);
  if (ws) return ws;
  const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
  for (const p of panes().filter((p) => tabs.has(p.tab) && p.cwd)) {
    // Mods may only read inside home: stop there (fs.exists throws outside it).
    const top = path(home());
    for (let d = path(p.cwd); d.startsWith(top + "/"); d = d.slice(0, d.lastIndexOf("/"))) {
      try { if (await fs.exists(`${d}/repositories.yaml`)) return d; } catch {}
    }
  }
  return null;
}

export const bin = (name) => `${appHome()}/mods/space-profiles/bin/${name}`;

// Windows runs no script by its #! line: bash goes first, Git for Windows' unless settings "bash" names another.
async function bash() {
  return (await settings()).bash || "C:/Program Files/Git/bin/bash.exe";
}
export async function scriptArgv(name, ...args) {
  return isWindows() ? [await bash(), bin(name), ...args] : [bin(name), ...args];
}
export async function runScript(name, args, options) {
  const [command, ...rest] = await scriptArgv(name, ...args);
  return exec(command, rest, options);
}
export async function shellArgv(command) {
  return isWindows() ? [await bash(), "-c", command] : ["sh", "-c", command];
}

// rundll32 hands the URL to the default browser without cmd re-reading its & and ? characters.
export const openUrl = (url) => url && (isWindows() ? exec("rundll32", ["url.dll,FileProtocolHandler", url])
  : exec(isLinux() ? "xdg-open" : "open", [url])).catch(() => null);

export function copyText(text) {
  if (isWindows()) return exec("powershell", ["-NoProfile", "-Command", `Set-Clipboard -Value '${text.replace(/'/g, "''")}'`]).catch(() => null);
  const to = isLinux() ? "{ wl-copy 2>/dev/null || xclip -selection clipboard; }" : "pbcopy";
  return exec("sh", ["-c", `printf %s "$1" | ${to}`, "_", text]).catch(() => null);
}

// VS Code: macOS by its app name; elsewhere its `code` launcher (on Windows a .cmd, so through cmd).
export function openInVsCode(target) {
  if (isWindows()) return exec("cmd", ["/c", "code", target.replace(/\//g, "\\")]).catch(() => null);
  return exec(isLinux() ? "code" : "open", isLinux() ? [target] : ["-a", "Visual Studio Code", target]).catch(() => null);
}
