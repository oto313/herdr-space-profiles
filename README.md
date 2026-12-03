# space-profiles

Spaces started from workspace profiles, and their ticket workspaces, in one mod. Installing and configuring it:
`AGENTS.md`. `props.role` picks the view:

| role | view |
|---|---|
| (none) | the + / cmd+N menu: new Herdr spaces from the profiles of a workspace, each starting Claude with that profile |
| `spaces` | the sidebar's spaces list (also takes the palette's "Remove ticket workspace") |
| `ticket-key` | the Jira key dialog of a ticket template |
| `panel` | the Ticket panel (Jira card, pull requests with CI); with `bar: true` its status-bar chip |
| `repos` | the `Repo:` picker: points the Git and Files panels at a repo, opens it in VS Code |
| `teardown` | "Remove ticket workspace" |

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
| Jira API token store: `JIRA_API_TOKEN`, macOS `security` or Linux `secret-tool` | Jira REST API (`bin/jira-token`) | for tickets |
| `gh` (logged in) | pull requests on GitHub | optional |
| `bkt` (logged in), `timeout` (GNU coreutils) | pull requests on Bitbucket Data Center | optional |
| opener and clipboard: macOS `open`, `pbcopy`; Linux `xdg-open`, `wl-copy` or `xclip`; Windows `rundll32`, PowerShell | opening links, copying the ticket key | yes |
| VS Code (on Linux and Windows its `code` launcher on the PATH) | the `Repo:` picker's "VS Code" button | optional |

## ~/.config/herdr-app/data/space-profiles/settings.json
Each person's own settings; the mod folder holds none, so it can be copied as is. Herdr keeps each mod's data under `data/<mod>/`; start from `settings.example.json`.
- `workspace`: the checkout whose `profiles/<name>/` folders are the templates (and where spaces start).
- `jira`: `site`, `user`, `keychainService` (the Keychain entry holding the API token) for fetching tickets.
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
- `askTicket` (bool): the menu asks for a Jira key; the ticket is fetched into the session and the space renamed `KEY: Summary`.
- `worktree` (bool or path): with a ticket, a git worktree of the workspace in `<workspace>/worktrees` (or the path),
  `<KEY>-<summary>`, every repo of its `repositories.yaml` on `feature/<KEY>-…` (`bugfix/…` for a Bug), checked out
  in a split under Claude. Removed with the palette's "Remove ticket workspace".
- `mcp` (list of names): MCP servers taken from `<workspace>/mcp.json`, the catalog shared by all profiles
  (`{ "mcpServers": … }`); a name missing there is reported and skipped.
- `strictMcp` (bool): the servers from `mcp` and `mcp.json` are the only ones (drops claude.ai connectors too); else they are added.
- `folder` (path): start somewhere other than the workspace.

## bin/
`claude-space` (the launcher), `claude-ticket` (Jira → `~/.claude/tickets/<KEY>.md`), `ticket-workspace` (worktrees),
`ticket-search` (the ticket dialog's suggestions and autocomplete: your open and recently viewed tickets, or a Jira search).
