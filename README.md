# space-profiles

Spaces started from workspace profiles, and their ticket workspaces, in one mod. Installing and configuring it:
`AGENTS.md`. `props.role` picks the view:

| role | view |
|---|---|
| (none) | the + / cmd+N menu: new Herdr spaces from the profiles of a workspace, each starting Claude with that profile. Its top row picks the sidebar folder the space goes in: the top level or an existing folder (←/→ or a click) |
| `spaces` | the sidebar's spaces list (also takes the palette's "Remove ticket workspace"). Spaces sit in **folders**: a new space goes in the folder picked in the new-space menu (its top row; default the top level), nothing is put in a folder by itself. Drag a space onto a folder's heading or a row in it to move it there, onto a top-level row to take it out; drag a heading to move the whole folder; the folder button beside the list's + makes an empty folder; the right-click menu has the same moves, **New folder…**, and on a heading Rename and Delete. A folder folds from its heading (kept in the block's local storage, `spaces.folded`). Where spaces were moved to is kept in shared state `space.dirs` (`dirs.js`) |
| `space-menu` | a space's right-click menu in the sidebar: Herdr's items, with **Move to bin** in place of Close. A binned space keeps its tabs and shells, but its Claude chats are stopped and stay asleep (also one a core restart brought back) until **Restore** (the ones the launcher started, on this computer; each terminal keeps the session id in a `claude.parked` label) and resume on Restore. It sits in the folded **Bin** at the bottom of the spaces list: click it to look, **Restore** puts it back, × deletes it (a dialog shows what goes). After `bin.days` days there (settings; default 5, 0: never) it is deleted by itself, unless an agent in it is still working. Deleting a ticket space also removes its ticket workspace (by hand: in a "Removing …" tab showing its progress; by the bin: in the background, with a notification), like "Remove ticket workspace" (worktrees go, branches with commits stay), unless another space is in that workspace too. Uncommitted work there is never deleted unasked: the space stays in the bin marked `uncommitted` until you delete it there with **Delete anyway** (`ticket-workspace --remove --force`) |
| `folder-name` | the dialog that names a new folder or renames one |
| `ticket-key` | the Jira key dialog of a ticket template |
| `custom-folder` | the folder dialog of the menu's "Custom…": a space with plain Claude (no profile) in any folder; remembers the last ones in `data/space-profiles/custom-folders.json`; the sidebar lists these spaces under a `Custom` heading (their terminals carry a `claude.custom` label) |
| `panel` | the Ticket panel (Jira card, pull requests with CI); with `bar: true` its status-bar chip |
| `repos` | the `Repo:` picker: points the Git and Files panels at a repo, opens it in VS Code |
| `teardown` | "Remove ticket workspace" |
| `launch` | "New agent tab" (cmd+shift+T, the palette's "New agent tab with options…"): a tab with `claude-space` like cmd+T, showing the space's defaults to change for this session: each MCP server of the workspace, each of your other servers and claude.ai connectors, Claude in Chrome (`--chrome` / `--no-chrome`), each plugin and the profile's skills, a Model row (Default, Fable, Opus, Sonnet, Haiku), plus more Claude arguments (presets: settings `launch.presets`). Changes go to `claude-space` as `--space-mcp`, `--space-strict-mcp`, `--space-deny`, `--space-plugins`, `--space-skills` |
| `tabs` | the tab bar: Herdr's own, plus a `Repo:` button, Git / Bots / Ticket panel buttons (each only when the layout has that panel) and a × that keeps the space; settings `tabs` turns these off (`"enabled": false`: all of them) |

## OpenRig

When OpenRig is installed (its `rig` layout exists in `layouts/`), the sidebar keeps OpenRig's Rig view to the
spaces you choose. Turn it on or off for the shown space with the palette's **OpenRig in this space**; such a space
shows a `rig` mark in the sidebar, and clicking the mark turns it off. Entering one of those spaces switches to the
`rig` layout, and entering any other space switches back to the layout you had before. Only a change of space
switches the layout: one you pick by hand stays until you move to another space. Until you choose, a space named
`OpenRig` counts as chosen. `"openrig": { "enabled": false }` in settings turns the switching off.

## Dependencies

| Tool | Needed for | Required |
|---|---|---|
| Herdr (with `hc`, herdr-core) | the mod itself; `claude-space` reads its terminal's labels with `hc` | yes |
| `bash` (3.2 or newer), `awk` | the `bin/` scripts; on Windows Git for Windows' bash (settings `bash` names another) | yes |
| `jq` | reading settings and API answers | yes |
| `git` | repo status, ticket worktrees | yes |
| `claude` (Claude Code) | the sessions a space starts; Jira fallback through its Atlassian MCP | yes |
| `curl` | Jira REST API | for tickets |
| Jira API token store: `JIRA_API_TOKEN`, Windows Credential Manager, macOS `security` or Linux `secret-tool` | Jira REST API (`bin/jira-token`) | for tickets |
| `gh` (logged in) | pull requests on GitHub | optional |
| `bkt` (logged in), `timeout` (GNU coreutils) | pull requests on Bitbucket Data Center | optional |
| opener and clipboard: macOS `open`, `pbcopy`; Linux `xdg-open`, `wl-copy` or `xclip`; Windows `rundll32`, PowerShell | opening links, copying the ticket key | yes |
| VS Code (on Linux and Windows its `code` launcher on the PATH) | the `Repo:` picker's "VS Code" button | optional |

### Other mods

Herdr has no mod dependencies: `mod.json` can't declare one, and nothing installs or loads another mod for this one.
The views find the mods below at run time, through the layout, and leave out what needs a missing one. Install each
by copying its folder to `~/.config/herdr-app/mods/` and adding its block to the layout.

| Mod | Source | Used by | Without it |
|---|---|---|---|
| `git-graph` | [oto313/herdr-git-graph](https://github.com/oto313/herdr-git-graph) (its `mods/git-graph/`) | tab bar's Git button (`panel-body` child `graph`); the `Repo:` picker points it at the picked repo | no Git button; the `Repo:` pick still moves the `files` panel |
| `herdr-bots` | not published | tab bar's Bots button (`panel-body` child `bots`) | no Bots button |
| `files`, `changes`, `menu`, `new-menu`, `pane`, `workspace-chrome` | shipped with Herdr | tab bar (panels, tab menu, + menu, icons) | always there |
| OpenRig's `rig` layout | `rig` CLI | switching to the Rig view per space ([OpenRig](#openrig)) | no switching |

## ~/.config/herdr-app/data/space-profiles/settings.json
Each person's own settings; the mod folder holds none, so it can be copied as is. Herdr keeps each mod's data under `data/<mod>/`; start from `settings.example.json`.
- `workspace`: the checkout whose `profiles/<name>/` folders are the templates (and where spaces start).
- `jira`: `site`, `user`, `keychainService` (the Keychain entry, Secret Service attribute or Windows Credential Manager
  generic credential holding the API token; on Windows one named `https://<site>/` is found too) for fetching tickets.
- `bash` (Windows only): the bash that runs the `bin/` scripts; default Git for Windows' `C:/Program Files/Git/bin/bash.exe`.
- `stash` (optional): `host` and `context` of the `bkt` CLI for Bitbucket Data Center pull requests, and `bots`:
  accounts whose replies don't count as review comments waiting on you (besides `svc_*`).

## <workspace>/profiles/<name>/
| File | Used as |
|---|---|
| `AGENTS.md` | appended to Claude's system prompt |
| `settings.json` | `--settings` |
| `skills/` | loaded as a plugin (`<name>-workspace:<skill>`) |
| `mcp.json` | `--mcp-config` (standard `{ "mcpServers": … }`), servers only this profile uses |
| `herdr.json` | the Herdr options below |

`herdr.json`:
- `askTicket` (bool): the menu asks for a Jira key; the ticket is fetched into the session and the space renamed to the ticket's summary (without its key; the key stays in the `claude.ticket` label of the space's terminals, where later sessions and the Ticket panel read it).
- `worktree` (bool or path): with a ticket, a git worktree of the workspace in `<workspace>/worktrees` (or the path),
  `<KEY>-<summary>`, every repo of its `repositories.yaml` on `feature/<KEY>-…` (`bugfix/…` for a Bug), checked out
  in a split under Claude. Removed with the palette's "Remove ticket workspace".
- `mcp` (list of names): MCP servers taken from `<workspace>/mcp.json`, the catalog shared by all profiles
  (`{ "mcpServers": … }`); a name missing there is reported and skipped.
- `strictMcp` (bool): the servers from `mcp` and `mcp.json` are the only ones (drops claude.ai connectors too); else they are added.
- `chrome` (bool): Claude in Chrome on (`--chrome`) or off (`--no-chrome`) for the profile's sessions; unset: Claude's own default. A `--chrome` / `--no-chrome` in the arguments wins.
- `folder` (path): start somewhere other than the workspace.

## bin/
`claude-space` (the launcher), `claude-ticket` (Jira → `~/.claude/tickets/<KEY>.md`), `ticket-workspace` (worktrees),
`ticket-search` (the ticket dialog's suggestions and autocomplete: your open and recently viewed tickets, or a Jira search).

## Windows
The `bin/` scripts run in Git for Windows' bash; `bin/platform.sh` evens out what differs there: the native `jq.exe`
gets `-b` (it writes CRLF otherwise), and paths are compared in git's `C:/…` form. A profile's `skills/` is linked into
its generated plugin with a directory junction (symlinks need Developer Mode), and the repos' split pane starts Git's
`bin/bash.exe` (settings `bash`). The Jira token can live in the Credential Manager (`bin/wincred-read.ps1` reads it).
Herdr runs a tab's program inside PowerShell, whose prompt stays when the launcher ends. Moving a space to the bin ends
its `claude.exe` with `taskkill` (Windows has no signals); restoring types `& '<bash.exe>' '<claude-space>'` at that
PowerShell prompt.
