# space-profiles: setup for agents

Read this when installing or configuring this mod. What the views do and how a profile folder is laid out is in
`README.md`.

The mod folder holds no personal settings: copy it as is to `~/.config/herdr-app/mods/space-profiles/`. Everything
specific to a person or company lives in its settings file and in the workspace's profile folders.

## 1. Tools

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

Check each with `command -v` and tell the person what is missing; don't install anything without asking.

## 2. Settings

`~/.config/herdr-app/data/space-profiles/settings.json` (Herdr's per-mod data folder; under `$HERDR_APP_HOME` when
that is set). Start from `settings.example.json` and ask the person for each value; never guess them.

| Key | Needed for | Value |
|---|---|---|
| `workspace` | everything | the checkout whose `profiles/<name>/` folders become the new-space menu; `~` allowed |
| `jira.site`, `jira.user` | ticket spaces, Ticket panel | Atlassian site (`example.atlassian.net`) and the person's Jira login e-mail |
| `jira.keychainService` | same | name of the stored Jira API token: Keychain service, Secret Service attribute or Credential Manager target (default `jira-api-token`) |
| `stash.host`, `stash.context` | PRs on Bitbucket Data Center | host of the Stash server; the `bkt` context logged in to it |
| `stash.bots` | PR comment counts | accounts whose replies don't count as comments waiting on the person (`svc_*` always skipped) |
| `tickets.groups` | the ticket dialog's suggestions | optional; list of `{name, jql}`, shown first in this order, each ticket under its first group (default: `Mine`, the person's open tickets); a group other than the person's own shows its name as a tag |
| `tickets.recent`, `tickets.perGroup` | same | optional; add recently viewed tickets after the groups (default `true`); at most this many tickets per group (default 25) |
| `launch.presets` | the "New agent tab" dialog | optional; `[{name, args}]` chips that fill its arguments (default Plan mode); the model has its own row (Default, Fable, Opus, Sonnet, Haiku) |
| `bin.days` | the sidebar's bin | optional; days a space stays in the bin before it is closed for good (default 5, `0`: never) |
| `tabs.enabled` | the tab bar (role `tabs`) | optional; `false` turns off every extra below, leaving a bar like Herdr's own (default `true`) |
| `tabs.repoButton` | same | optional; the `Repo:` button and the Git/Files panels following its pick (default `true`) |
| `tabs.panels` | same | optional; extra panel buttons, any of `graph`, `bots`, `ticket` (default all three). A button shows only when the layout's `panel-body` stack has a child with that id |
| `bash` | Windows only | path of the bash that runs the `bin/` scripts (default `C:/Program Files/Git/bin/bash.exe`) |

Leave out `stash` without Bitbucket Data Center.

The Jira API token is a secret: the person stores it themselves; never put it in a file or a command line you run.
`bin/jira-token` looks for it in this order:

| Where | How the person stores it |
|---|---|
| `JIRA_API_TOKEN` environment variable | their shell profile or the system environment (any OS) |
| Windows Credential Manager (generic credential) | `cmdkey /generic:<jira.keychainService> /user:<jira.user> /pass` (prompts), or Control Panel → Credential Manager → Windows Credentials → Add a generic credential. One named `https://<jira.site>/` is found too |
| macOS Keychain (`security`) | `security add-generic-password -a <jira.user> -s <jira.keychainService> -w` (prompts) |
| Linux Secret Service (`secret-tool`) | `secret-tool store --label "Jira API token" service <jira.keychainService> account <jira.user>` (prompts) |

## 3. Profiles

Each folder in `<workspace>/profiles/` is one entry of the new-space menu; at least an `AGENTS.md` in it. Its
`herdr.json` turns on ticket spaces (`askTicket`) and ticket worktrees (`worktree`, which needs a
`repositories.yaml` in the workspace). See `README.md` for every file and option.

## 4. Layout and keys

The mod docks nowhere by itself (`"place": "none"`); each view is a layout block whose `props.role` picks it. Add
the ones the person wants to their layout (`~/.config/herdr-app/layouts/<name>.json`, or `run("layout.set")`):

```jsonc
// sidebar: replaces the stock "spaces" block (adds ticket rows and the + menu)
{ "id": "spaces", "type": "block", "content": { "mod": "space-profiles", "props": { "role": "spaces" } } }
// side panel: one more child of the panel's stack (block id "ticket", stack id "panel-body")
{ "id": "ticket", "content": { "mod": "space-profiles", "props": { "role": "panel" } } }
// status row: the ticket chip
{ "id": "ticket-status", "type": "block", "content": { "mod": "space-profiles", "props": { "role": "panel", "bar": true } } }
// tab bar: replaces the stock "tabs" block (Repo: button, Git/Bots/Ticket panel buttons, × keeps the space)
{ "id": "tabs", "type": "block", "content": { "mod": "space-profiles", "props": { "role": "tabs" } }, "size": { "px": 42 }, "window_drag": true }
```

Keys in `~/.config/herdr-app/keys.json` (`global`):

```jsonc
"cmd-n": "mod.open:space-profiles",   // the new-space menu (the mod's view without a role)
"cmd-t": { "command": "tab.new", "args": { "argv": ["<app home>/mods/space-profiles/bin/claude-space"] } },
"cmd-shift-t": "space-profiles.launch",  // "New agent tab": the space's defaults (MCP servers, connectors, plugins) to change for once
"cmd-w": "space-profiles.close-tab",          // closing a space's last tab leaves the space, with a fresh shell tab
"cmd-shift-w": "space-profiles.close-pane"    // the same for a tab's only pane
```

Both are handled by the sidebar block (role `spaces`). Herdr's own `tab.close` and `pane.close` (the pane header's ×,
the tab menu's Close, a shell's `exit`) still close the space with its last tab.

On Windows a script doesn't start by its `#!` line: bind `ctrl-n` / `ctrl-t` (or `ctrl-shift-n` / `ctrl-shift-t`,
which leave the shell's own ctrl+N and ctrl+T alone) instead, and put bash first in the argv,
e.g. `["C:/Program Files/Git/bin/bash.exe", "<app home>/mods/space-profiles/bin/claude-space"]`. The views do this
themselves.

The palette gets "Remove ticket workspace" from `mod.json`; it is handled by the sidebar block, so it works only in
a layout that shows the `spaces` role.

Other mods these views work with (optional; Herdr has no mod dependencies, so each is found at run time and left out
when missing):
- The tab bar (role `tabs`) shows a Git button for a `panel-body` child `graph` (git-graph mod) and a Bots button for
  a child `bots` (herdr-bots mod), each only when the layout has that child.
- The `Repo:` picker (role `repos`) opens from a tab-bar button: `openOverlay({ mod: "space-profiles", kind: "popup",
  width: 380, height: 480, props: { role: "repos" } })`. It points the layout blocks `graph` (git-graph mod) and
  `files` at the picked repo through their `props.folder`; a block whose mod ignores `props.folder` keeps following
  the focused terminal.
- A tab-bar button for the Ticket panel selects child `ticket` of stack `panel-body`.

## 5. Check

```
herdr-app check ~/.config/herdr-app/mods/space-profiles     # loads the mod, reports errors
herdr-app status                                            # "errors": [] once it runs
~/.config/herdr-app/mods/space-profiles/bin/ticket-info <KEY>   # Jira settings and token: prints the ticket as JSON
```

Then open the new-space menu: it lists the profiles, or names what is missing in red.
