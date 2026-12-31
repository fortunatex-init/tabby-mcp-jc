# Tabby MCP by JC

[![version](https://img.shields.io/badge/version-0.8.1-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![CI](https://github.com/fortunatex-init/tabby-mcp-jc/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/fortunatex-init/tabby-mcp-jc/actions/workflows/ci.yml)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-MIT-green)](https://opensource.org/license/mit)
[![View Tabby MCP by JC on Glama](https://img.shields.io/badge/Glama-MCP%20Server-5468e7)](https://glama.ai/mcp/servers/fortunatex-init/tabby-mcp-jc)

**English** · [简体中文](README.zh-CN.md) · [Quick start](#install-and-connect) · [Examples](#example-prompts) · [Permissions](#terminal-and-file-permissions) · [MCP tools](#mcp-tools) · [Development](#development)

**Your terminals. Your control. AI-powered.**

Connect **Claude Desktop, Codex or Grok Build** to your open [Tabby](https://tabby.sh/) terminals, SSH sessions and SFTP workflows with `tabby-mcp-jc`.
Tabby handles SSH authentication. Your assistant can read output with your permission and type a command for review.
**By default, you press Enter to run it.**

[![Codex finds a port conflict in the staging SSH tab. The user reviews the command in Tabby and presses Enter to identify the process.](docs/media/port-3000.gif)](https://youtu.be/LVzqlR21O1w)

[**Watch the one-minute demo on YouTube**](https://youtu.be/LVzqlR21O1w) · English narration · English and Chinese captions

In this simulated SSH session, Codex traces a startup failure to a Node.js process already listening on port 3000.

## Install and connect

1. **Install the plugin.** In Tabby, open **Settings → Plugins**, search for `tabby-mcp-jc` and install it. Restart Tabby after installing or upgrading.
2. **Connect a client.** Open **Settings → Tabby MCP by JC → Clients** (listed as **MCP Server** in the published 0.8.1 plugin). Select Claude, Codex or Grok Build and click **Connect**. The plugin backs up the configuration file and asks before replacing an existing entry.
3. **Refresh the client.** Restart Claude Desktop or refresh MCP in Codex or Grok Build. Open a terminal tab in Tabby and ask your assistant to list the tabs.

> List my open Tabby terminals. Show the name and connection status of each tab. Don't run any commands.

To try the demo, enable **Read terminal output** under **Tabby MCP by JC → Settings → Model permissions**.
Reading is off by default. Enabling it gives connected clients access to output in **all tabs**.

## Example prompts

Replace `staging` and `build` with your tab names.

| Task | Ask your assistant |
| --- | --- |
| Diagnose a failed startup | “Read the last error in `staging`. Why did the app fail to start? Use only the output already there.” |
| Review a command | “Type a command in `staging` to show which process is listening on port 3000. Leave it for me to run.” |
| Follow a build | “Wait for the build in `build` to finish. If it fails, show the first error with the surrounding lines.” |
| Explain a selection | “Explain the stack trace I selected in `staging`. Keep the original line numbers.” |
| Transfer a file | “Download `/tmp/app.log` from `staging` to `C:\Temp\app.log` over SFTP.” |
| Reuse instructions | “Read the shared skill `Linux/Debian.md` and summarize the checks it recommends.” |

## Connections and permissions

The MCP server runs inside Tabby. Use the toolbar button to open its settings. Press `Ctrl-Shift-M` (default) to pause or resume MCP requests.
The same control is available in the service panel and the toolbar submenu.

<details>
<summary>Client setup, connection status and Claude migration</summary>

| Client | Connection |
| --- | --- |
| Claude Desktop | Claude launches the bundled Rust bridge over stdio. It reads the local port and token and connects to Tabby's HTTP listener. No separate Node.js or Rust installation is needed. |
| Codex | Streamable HTTP. **Connect** writes the URL and Bearer header to the Codex TOML configuration. |
| Grok Build (formerly Cursor) | Streamable HTTP. **Connect** writes the URL and Bearer header to `~/.cursor/mcp.json`, the global path retained in the [official MCP documentation](https://docs.grok.com/build/agents-window/mcp). |
| Other clients | In **Clients → Other**, check the listener scope at the top and choose a URL the client can reach. The preview omits the token. Use **Copy setup instructions with Token** and paste only into a trusted assistant in the target client to merge settings, reconnect and verify with `list_tabs`. |

A filled circle means the local client is configured. An empty circle means it can be connected. **Other** uses a
diamond to show whether the HTTP endpoint is available. The count above the clients shows how many of the three local
clients are configured.

![Tabby MCP by JC 0.8.0 with Codex configured over Streamable HTTP](docs/screenshots/v0.8.0/en/clients.png)

**Migrating an existing Claude setup** takes one configuration update. Choose **Clients → Claude → Update configuration**,
confirm the backup and replacement, then restart Claude. The existing `node dist/shim.js` setup keeps working until you switch.
Tabby updates the native program in the plugin data directory's `bin` folder on startup without rewriting Claude's configuration.
Start Tabby and check that its HTTP listener is running before connecting Claude. Reconnect MCP in Claude after a service
restart or to refresh the tool list.

</details>

<details>
<summary>Network, Bearer tokens and HTTP sessions</summary>

The HTTP listener runs inside Tabby and binds to `127.0.0.1` by default. The usual URL is `http://127.0.0.1:18765/mcp`.
At startup, Tabby tries nearby ports if the default port is busy. Windows using the same configuration share one listener.

Click the pencil beside the HTTP port or go to **Clients → Other → Network and credentials**. Enter a port from 1 to 65535 and click **Apply**. The reset button fills in 18765. If the new port is unavailable, the current listener stays active. A valid `TABBY_MCP_HTTP_PORT` environment variable takes precedence over this setting.

After a switch, you can back up and update matching Codex and Grok Build entries. Update other HTTP clients manually and reconnect. The Bearer token stays the same.

In **Clients → Other → Network and credentials**, choose **Local only** or **LAN** and view, copy, or reset the shared Bearer token.
Changing the scope restarts the HTTP listener. Local clients still use `127.0.0.1`. **Restart MCP** restarts the current window’s MCP pipe and
refreshes its HTTP service. Loading an upgraded plugin requires restarting Tabby itself.

HTTP requests require Bearer authentication and an allowed Origin. Resetting the token invalidates it immediately. Tabby updates matching Codex and Grok Build entries. Restart Claude Desktop and update remote clients after a reset.

Clients must register their name with `initialize` before listing or calling tools. HTTP clients send the issued
`Mcp-Session-Id` on subsequent requests. A missing session ID returns HTTP 400. An expired or closed session returns
HTTP 404 and requires a new handshake. The audit log shows the client name declared during that session’s handshake.

</details>

### Terminal and file permissions

In **Settings → Model permissions**, the eight permissions below default to off. Upgrades keep existing settings for reading terminals, automatic Enter, uploads and downloads. Each setting applies to **all tabs**. The default read limit is 200 lines per call. Tabby stores these settings under `tabbyMcp` in `config.yaml`.

| New permission | Tool | Field in `list_tabs.permissions` | Denial code |
| --- | --- | --- | --- |
| Write to terminals | `write_terminal` | `allow_write_terminal` | `write_disabled` |
| Send terminal keys | `send_keys` | `allow_send_keys` | `send_keys_disabled` |
| List saved profiles | `list_profiles` | `allow_list_profiles` | `profiles_disabled` |
| Open or reconnect terminals | `connect_tab` | `allow_connect_tab` | `connect_disabled` |
| Close temporary terminals | `close_tab` | `allow_close_tab` | `close_disabled` |
| Browse remote directories | `list_files` | `allow_list_files` | `list_files_disabled` |
| Read shared skills | `list_skills`, `read_skill` | `allow_read_skills` | `skill_read_disabled` |
| Save shared skills | `save_skill` | `allow_save_skill` | `skill_save_disabled` |

Turning off terminal writing blocks all command input, including whitelisted commands and automatic Enter. A known ID can be used to connect without listing profiles. When shared reading is off, `read_skill` for `SKILL.md` returns the bundled guide (`builtin: true`) without user edits or a revision. `list_tabs` remains available for open tabs and permissions.

**Migration**  Use `connect_tab` in place of `open_tab` and `reconnect_tab`. For `read_selection`, call `read_terminal` with `source: "selection"`. Refresh the client tool list and update scripts using the old names.

<details>
<summary>How typing, waiting and automatic Enter work</summary>

![Model permissions with terminal reading and writing enabled and Wait for Enter selected](docs/screenshots/v0.8.0/en/permissions.png)

When `submit` is omitted or `false`, `write_terminal` types the command for review. If waiting for Enter is enabled, the
agent can call `await_enter` until you press Enter. Turn on **Auto Enter** (`allowAutoEnter`) and
confirm in the dialog to let the agent request `submit: true` in the same write. If the permission is off when the
command is written, `write_terminal` types it for you to submit manually. Every successful write returns
`auto_enter_allowed` with the permission at write time and `submitted` to indicate whether Enter was sent.
Enable **Read terminal output** to set the line limit in the same row. Enable **Write to terminals** to choose **Wait for Enter** or **Auto Enter** in that row. Upgrades keep Auto Enter if previously authorized and otherwise select Wait for Enter. Only Wait for Enter allows the agent to wait with `await_enter`. Turning writing off hides and disables both options while preserving your choice.

Agent instructions ask for one short command when possible and at most three per write. Each pipeline stage and each
command inside an inline shell script counts separately.

`write_terminal` strips newlines. If the prompt contains unsubmitted text, it returns `pending_input` and leaves the line intact.

</details>

<details>
<summary>SFTP transfers, overwrites and upload resume</summary>

Use a connected SSH tab with SFTP support. Enable uploads or downloads separately as needed.

For file transfers, provide `tab_id`, `local_path` and `remote_path` with the filenames and existing parent directories.
Successful transfers replace the target. A failed or cancelled download preserves the previous local file. Tabby’s
transfer list shows progress and speed and lets you cancel. To resume an interrupted upload, retry the same paths with
`resume: true`. The plugin verifies the remote prefix before appending. `bytes_transferred` counts the bytes sent by
that call.

</details>

### Command confirmation and whitelist

**Confirm outside the whitelist** is on by default. Tabby asks before typing an unmatched command, even when automatic Enter is off.
Check the target tab and the command. **Write** leaves the command at the prompt. When the client requests automatic submission and you have enabled it, the button reads **Type and press Enter**.

When Tabby is in the background, its taskbar icon flashes without taking focus. Returning to the window stops the flashing.
The 30-second countdown runs only in the foreground. A timeout or client disconnect closes the request without typing anything.

<details>
<summary>Review the approval dialog and test whitelist rules</summary>

![Tabby asks permission to type an lsof command in the staging SSH tab and leaves Enter to the user](docs/screenshots/v0.8.0/en/approval.png)

The **Whitelist** tab shows compact groups by command prefix. The regular expression group starts collapsed, and long
expressions wrap when expanded. When saving or matching a plain command rule, Tabby trims the ends and collapses
spaces and tabs between arguments. Spaces inside quotes are preserved.

Select **Test command** at the top right to see the matched rule for each segment and whether writing the command
would prompt for confirmation. For an unmatched segment, select **Add to whitelist** to review the suggested rule
before saving it.

</details>

### Shared skills

Clients share Markdown files in **Skill management**. For every proposed save, Tabby shows the caller, path, explanation and diff.
You decide whether to save. Rejecting, cancelling or receiving an outdated revision leaves the file intact.

<details>
<summary>Organize skills and restore the built-in guide</summary>

![Editing the name, description and keywords of a shared skill for diagnosing port conflicts](docs/screenshots/v0.8.0/en/skills.png)

Open **Skill management** to browse, search, preview and edit Markdown. The tree starts with the files and folders
inside `skills`. Select **Create** at the top or in a folder’s context menu and choose the parent folder in the dialog.
For a Markdown file, entering `Debian` creates `Debian.md` in that folder. Asking an agent to save a skill named
`Debian` creates `Debian.md` at the root. Use an explicit path such as `Linux/Debian.md` to place it in a subfolder.

On Windows, all connected agents share `%APPDATA%\tabby\tabby-mcp-jc\skills`. The MCP user guide (**MCP使用指南**) is
pinned to the top of the tree and protected from deletion. Agents read it at `SKILL.md`. Open the guide to edit its
content. Right-click its tree entry and choose **Restore default** to restore the bundled text.

**Read skills on demand.** Call `list_tabs({})` directly to inspect terminals. To check how command execution works, read
just that section with `read_skill({"path":"SKILL.md","section":"execution"})`. The guide supports `overview`, `sessions`,
`execution`, `output`, `examples`, `sftp`, `skills` and `editor`.

- **Find a skill.** With shared reading enabled, use `list_skills({"query":"Docker mirror"})` to search paths, names,
  titles, descriptions and keywords. Files matching more terms rank higher. If you know the path, read it directly.
  Expand **Skill details** when editing a skill to set optional YAML front matter fields `name`, `description` and
  `keywords`. Existing files work as they are. The index reads the first 8 KiB of a file and reuses unchanged entries.
- **Browse a folder.** `list_skills({})` returns one page at the root. Set `path` to choose a folder. Searches with a
  query include subfolders by default. Override this with `recursive`. Results contain a flat array of `entries`,
  `total`, `offset` and `has_more`. The default `limit` is 20 and the maximum is 100.
- **Read a section.** `read_skill({"path":"ops/Docker.md","section":"Mirrors","limit":30})` starts at the heading
  and includes its subsections. For paging, `offset` counts lines from zero within the section or file. The maximum
  `limit` is 500 lines. An offset alone selects up to 100 lines. Both `total_lines` and `has_more` refer to that range.
  Before updating a file, pass just `path` to read the full text and use its `revision` when saving. Revisions marked
  `partial: true` cannot be used to replace a file.

Drag another node's handle to reorder it among its siblings. The order is saved automatically, and new nodes follow the
saved order. Use **Edit** to change its name or parent folder. The node type and Markdown file extension are fixed. You
can also delete these nodes and drag the divider to adjust the tree's width.

An upgrade refreshes an unmodified guide automatically. If both your copy and the bundled guide have changed, choose which version to keep.

</details>

### Audit logs

Open **Logs** to see who called each tool, when it ran, the command and the result.
Filter by keyword, caller or result. **Test whitelist** checks a recorded command against the current rules without running it.

<details>
<summary>Pagination, log retention and deletion</summary>

Entries appear newest first in local time (`yyyy-MM-dd HH:mm:ss`). The default page size is 10. You can also choose 20, 50 or 100. Closing the whitelist test keeps your current page and filters.

In **Logs → Log settings**, toggle logging, view the file path or set how many days to keep, including today (default 30). Saving a new period removes expired logs. **Clear all logs** asks for confirmation before deleting entries across all pages and filters.

![Audit log showing Codex checking port 3000 in the staging tab and waiting for the user to press Enter](docs/screenshots/v0.8.0/en/audit.png)

</details>

## MCP tools

Start with `list_tabs` and pass the chosen tab’s ID as `tab_id`. To open a saved profile, use `list_profiles` and `connect_tab`.

| Tool | What it does |
| --- | --- |
| `list_tabs` | Lists local and SSH terminals, their origin and the current global permissions. |
| `list_profiles` | Lists local and SSH profile IDs, names, groups, types and open status. |
| `connect_tab` | Opens or reuses a saved profile by `profile_id`, or reconnects a specific `tab_id`. |
| `close_tab` | Closes an MCP-created terminal after approval. In a split, only the selected pane is closed. |
| `read_terminal` | Reads plain text. Pass the previous `cursor` to read new output. After a write, reading starts at the written line. |
| `search_terminal` | Searches by keyword or pattern and returns matching lines with context or a count. |
| `await_output` | Waits for a match, new output, inactivity, disconnection, an alternate screen exit or command completion. |
| `write_terminal` | Types a command for review by default. With permission, the agent can send `submit: true` to submit it immediately. Existing unsubmitted input is protected. |
| `send_keys` | Sends one key after approval. Supports `Ctrl+C`, `Ctrl+D`, `Ctrl+U`, `Esc` and `q`. |
| `await_enter` | Waits up to about 30 seconds for your Enter key. Returns `submitted` or `timed_out`, with optional terminal output. |
| `list_files` | Lists a remote directory over SFTP with its own permission. |
| `upload_file` | Uploads one local file through the selected SSH tab’s SFTP connection. Supports verified resume. |
| `download_file` | Downloads a remote file to the computer running Tabby. |
| `list_skills` | Searches or browses summaries of shared skills by page. |
| `read_skill` | Reads a Markdown file, one section or a range of lines. |
| `save_skill` | Proposes complete Markdown content and a change description for approval in Tabby. |

### Opening terminals and identifying the active client

Check the group and name in `list_profiles`, then pass the profile’s `id` to `connect_tab` as `profile_id`.
Tabby reuses a matching tab across windows by default. Set `reuse_existing: false` to open a new one.
Clients receive profile summaries only. Tabby handles authentication. Use the returned `tab_id` for subsequent calls.
`ready` reports frontend readiness and `connected` reports whether the session is open. New tabs may still be connecting.
To reconnect an existing tab, pass its `tab_id` to `connect_tab`. Supply exactly one of the two IDs.

A single teal terminal icon with a sparkle gently pulses after the tab title during MCP activity, even when multiple clients
read and write at the same time. Hover to see the clients and their operations. The icon fades out over three seconds after
the last call ends. It stays still when reduced motion is enabled. A command may still be running.

### Reading a selection, searching and waiting for output

All three tools require **Read terminal output** and respect the configured line limit. Each takes a `tab_id` and sends no commands.

<details>
<summary>Selection limits, search options and a build example</summary>

- `read_terminal` (`source: "selection"`) returns `has_selection: false` for an empty selection. Long selections keep the first lines and set `truncated`.
- `search_terminal` looks for a case-sensitive literal `keyword`. It returns up to five hits, newest first. Use `direction: "forward"` for oldest first, `limit` for the hit count and `before` and `after` for context. Hits and context share one line limit. Alternate-screen searches cover only the current screen.
- `await_output` can wait for several outcomes. Replace `tab_id` in this build example with the target tab’s ID.

```json
{
  "tab_id": "1234:tab-1",
  "patterns": ["BUILD SUCCESS", "BUILD FAILURE"],
  "timeout": 60,
  "include_output": true
}
```

`patterns` are line-based regular expressions by default. Set `regex: false` for literal matches. The tool first checks
output after the most recent write line. Without a valid write marker it watches new output only.
A match returns `matched_pattern`. The default timeout is 30 seconds and returns `timed_out: true`.
Omit `patterns` to wait for new output or set `condition` to `idle` (default `idle_ms` is 1000), `disconnected` or
`alt_screen_exit`. Use `await_enter` to wait for the user to press Enter. Neither a match nor an idle terminal proves success.

</details>

### Connection status, read sources and exit codes

<details>
<summary>Tab status, reconnect options and output sources</summary>

- The top-level `permissions` snapshot from `list_tabs` includes the eight fields above plus `allow_read_terminal`, `allow_auto_enter`, `allow_wait_enter`, `allow_upload_file`, `allow_download_file` and `max_read_lines`. Each operation checks current permissions again.
- Pass `tab_id`, `key` and `explanation` to `send_keys`. For example, send `Ctrl+C` to interrupt a running log stream. After `sent: true`, check the outcome with `await_output` or `read_terminal`. Use `write_terminal` to submit commands.
- Pass `tab_id` and `explanation` to `close_tab`. Clean up only terminals opened for this task with `reused: false`. The `created_by_mcp` flag only indicates origin. The tool preserves user-created and pinned tabs, pending input and detected foreground tasks. Check before approving because some shells lack command markers. Tabby may also ask for disconnect confirmation.
- Pass `tab_id` and a directory `remote_path` to `list_files`. The response contains `path` and single-level `entries` with `name`, `type` (file, directory or symlink), `size` in bytes and `modified_at` in UTC. Directory browsing and downloads have independent permissions.
- `list_tabs` includes the profile ID, group, `connected` and `pending_input`. The `ai_activity` field reports the active client, direction and elapsed milliseconds, with additional calls under `concurrent`. It is null when idle.
- `connect_tab` prefers connected tabs across windows. Enable `reconnect_if_disconnected` to reconnect a reused tab or `wait_until_connected` to wait for the session. Both default to false. The default 30-second connection timeout leaves the tab open. Complete interactive authentication in Tabby when the status is `auth_required`.
- `read_terminal.source` defaults to `auto`. Choose `screen`, `scrollback`, `selection`, `incremental` (requires a `cursor`) or `last_command`. The last option uses shell boundaries when present. Its fallback starts after the last write and its wrapped rows, so later prompts may be included. Missing positions return `command_unavailable`.
- `search_terminal` accepts either `keyword` or a `patterns` array. Use `regex`, `ignore_case` and an `exclude` array to adjust matching. Set `scope` to `scrollback` (default), `screen` or `last_command`. Overlapping context is deduplicated. Set `count_only: true` for the total number of matching logical lines without their text.

</details>

<details>
<summary>Wait for a command to finish and inspect its exit code</summary>

The optional `wait` object on `write_terminal` takes the same options as `await_output`. Omit it or use `condition: "none"` for the original immediate response. Providing `patterns` selects pattern matching. The following request waits for the shell to report completion if the command was submitted and reading is enabled.

```json
{
  "tab_id": "1234:tab-1",
  "text": "pnpm build",
  "explanation": "Build the project and check the compiler result",
  "submit": true,
  "wait": {
    "condition": "exit",
    "timeout": 60,
    "include_output": true,
    "lines": 30
  }
}
```

Use `await_enter` after `awaiting_enter`. A submitted command with reading disabled returns `read_disabled`.
After a timeout or interrupted wait, check `submitted`. Resume waiting with `await_output` without resending the command.

`exit` uses paired C and D [shell integration markers](https://code.visualstudio.com/docs/terminal/shell-integration#_supported-escape-sequences) from OSC 133 or 633 in the same session. It reports `completed`, `exit_code` and `duration_ms` without changing the command or shell configuration. Missing markers lead to a timeout. An unknown exit code is `null`. Terminal applications can also emit these markers, so check the output for important operations.

</details>

<details>
<summary>Optional shell integration for Bash over SSH</summary>

For an interactive SSH session running Bash 4.4 or later without exit markers, back up `~/.bashrc`, append the following snippet and reconnect. It activates only when both `PS0` and `PROMPT_COMMAND` are empty, leaving existing hooks intact.

```bash
if [[ $- == *i* && -n ${SSH_TTY-} && -z ${PS0-} && -z ${PROMPT_COMMAND[*]-} ]]; then
    PS0='\[\e]133;C\a\]'
    PROMPT_COMMAND='printf "\033]133;D;%d\007" "$?"'
fi
```

</details>

## Development

Use Node.js 24, the pnpm version pinned in `package.json`, and stable Rust for development. Both `pnpm test` and
`pnpm build` compile the local Claude bridge first. On Linux, install the musl target for your architecture.
Plugin users do not need these build tools.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm check:shim
```

Tabby supplies Angular and ng-bootstrap at runtime. The Angular 20 development packages provide types only.
Keep the bundled CDK on the same major version as Tabby’s Angular runtime (15). Check host API availability
before using newer framework APIs, even if TypeScript accepts them.

### Standalone MCP discovery (Glama)

Use the repository Dockerfile or the following commands to inspect the MCP server over stdio.
Tabby loads `dist/index.js` as a module to get the desktop plugin. Glama can run the same file
directly with `tsx dist/index.js` after `pnpm install`, before webpack has built the plugin.
The installed plugin uses compiled JavaScript and needs no `tsx` runtime.

```sh
pnpm install --frozen-lockfile
pnpm build:mcp
pnpm check:shim
node dist/shim.js
```

`pnpm check:shim` verifies the handshake and tool schemas in an isolated directory without calling tools.
For Glama's build spec, use the first three commands as build steps and `["mcp-proxy", "--", "node", "dist/shim.js"]` as the command.
Terminal operations require a running Tabby instance on the same machine. A hosted inspector cannot access your desktop sessions.

### Plugin development

Start Tabby with `TABBY_PLUGINS` pointing to this repository to load the local build. Runtime styles use Tabby and
Bootstrap CSS variables. `src/styles/tabby-theme-vars.css` provides editor references.

Register protocol checks in `src/core/mcp-interceptors.ts`. HTTP, stdio and the window pipe run these checks in order
before dispatching a method. The first rejection stops the request.

<details>
<summary>Cross-platform builds and publishing</summary>

Before publishing, `prepublishOnly` runs `node scripts/build-shim.mjs --all` for Windows, macOS and Linux on x64 and ARM64.
On a Windows release machine, install the six targets listed in that script with `rustup target add`, the x64 and ARM64
MSVC build tools, and the Windows SDK. Cross-compiling for macOS uses Zig and cargo-zigbuild. Put them on PATH or run
`python -m pip install --target build/zig-sdk ziglang` and `python -m pip install --target build/zig-tools --no-deps cargo-zigbuild`.
To build a single target, run a command such as `pnpm build:shim linux-arm64`. The package retains `dist/shim.js` for legacy configurations.

Run `npm publish --dry-run` from the repository root to verify the release, then run `npm publish` from that directory.
Publishing a local `.tgz` directly skips the build and checks and can expose its local path in npm metadata.
The Rust build remaps source paths. Both `npm pack` and directory publishing run a `prepack` check that rejects files containing local paths.

</details>

## License

Copyright (c) 2026 FortunateX

Licensed under the [MIT License](https://opensource.org/license/mit).
