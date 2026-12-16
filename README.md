# tabby-mcp-jc

[![version](https://img.shields.io/badge/version-0.7.2-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-CC%20BY--NC%204.0-green)](https://creativecommons.org/licenses/by-nc/4.0/)

[English](README.md) | [简体中文](README.zh-CN.md)

Connect Claude, Codex or Grok Build to your Tabby terminals. An agent can find a tab, read its output and type a command
for review. **By default, you press Enter.** You can also grant the agent permission to press Enter. The clients can
share Markdown skills and transfer files through an existing SSH session.

![MCP Server 0.5.0 showing local pipe and HTTP status, port, URL, and service controls](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/overview.png)

## Install and connect

1. In [Tabby](https://tabby.sh/), open **Settings → Plugins**, search for `tabby-mcp-jc`, and install it. Restart Tabby
   after installing or upgrading.
2. Open **Settings → MCP Server → Clients**. Choose **Claude**, **Codex** or **Grok Build** and click **Connect**. Tabby
   backs up the configuration file before writing and asks before replacing an existing `tabby-mcp-jc` entry.
3. Restart Claude Desktop or refresh MCP in Codex or Grok Build. Ask the agent to list your Tabby tabs to check the
   connection.

A filled circle means the local client is configured. An empty circle means it can be connected. **Other** uses a
diamond to show whether the HTTP endpoint is available. The count above the clients shows how many of the three local
clients are configured.

![Clients tab with Codex selected and one local client connected](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/clients.png)

| Client                       | Connection                                                                                                                                                                                          |
|------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Claude Desktop               | Claude launches the bundled Rust bridge over stdio. It reads the local port and token and connects to Tabby's HTTP listener. No separate Node.js or Rust installation is needed. |
| Codex                        | Streamable HTTP. **Connect** writes the URL and Bearer header to the Codex TOML configuration.                                                                                                      |
| Grok Build (formerly Cursor) | Streamable HTTP. **Connect** writes the URL and Bearer header to `~/.cursor/mcp.json`, the global path retained in the [official MCP documentation](https://docs.grok.com/build/agents-window/mcp). |
| Other clients                | Open **Clients → Other**, select a local, LAN or existing HTTPS tunnel address, and use **Copy connection prompt**. The copied prompt includes the token. Share it only with the intended client.   |

**Migrating an existing Claude setup** takes one configuration update. Choose **Clients → Claude → Update configuration**,
confirm the backup and replacement, then restart Claude. The existing `node dist/shim.js` setup keeps working until you switch.
Tabby updates the native program in the plugin data directory's `bin` folder on startup without rewriting Claude's configuration.
Start Tabby and check that its HTTP listener is running before connecting Claude. Reconnect MCP in Claude after a service
restart or to refresh the tool list.

The HTTP listener runs inside Tabby and binds to `127.0.0.1` by default. The usual URL is `http://127.0.0.1:18765/mcp`.
Use the address shown in settings if the port is occupied. Windows using the same configuration share one listener.
In **Clients → Network and credentials**, choose **Local only** or **LAN** and view, copy, or reset the shared Bearer token.
Changing the scope restarts the HTTP listener. Local clients still use `127.0.0.1`. **Restart MCP** restarts the current window’s MCP pipe and
refreshes its HTTP service. Loading an upgraded plugin requires restarting Tabby itself.

## MCP tools

| Tool             | What it does                                                                                                                                                 |
|------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `list_tabs`      | Lists local and SSH terminal tabs and their IDs.                                                                                                             |
| `list_profiles` | Lists local and SSH profile IDs, names, groups, types and open status. |
| `open_tab` | Opens a saved profile by ID, reusing an existing tab by default. |
| `reconnect_tab`  | Reconnects a disconnected tab using Tabby’s built-in reconnect feature and keeps the same tab ID.                                                              |
| `read_terminal`  | Reads plain text. Pass the previous `cursor` to read new output. After a write, reading starts at the written line.                                          |
| `read_selection` | Reads the tab’s selected text with indentation preserved, without accessing the clipboard. |
| `search_terminal` | Finds a keyword in the terminal buffer and returns matching lines with context. |
| `await_output` | Waits for a match, new output, inactivity, disconnection or exit from the alternate screen. |
| `write_terminal` | Types a command for review by default. With permission, the agent can send `submit: true` to submit it immediately. Existing unsubmitted input is protected. |
| `await_enter`    | Waits up to about 30 seconds for your Enter key. Returns `submitted` or `timed_out`, with optional terminal output.                                          |
| `upload_file`    | Uploads one local file through the selected SSH tab’s SFTP connection. Supports verified resume.                                                             |
| `download_file`  | Downloads a remote file to the computer running Tabby.                                                                                                       |
| `list_skills`    | Lists shared Markdown files and folders.                                                                                                                     |
| `read_skill`     | Reads a Markdown file and its revision.                                                                                                                      |
| `save_skill`     | Proposes complete Markdown content and a change description for approval in Tabby.                                                                           |

### Opening terminals and identifying the active client

Check the group and name in `list_profiles`, then pass the profile’s `id` to `open_tab` as `profile_id`.
Tabby reuses a matching tab across windows by default. Set `reuse_existing: false` to open a new one.
Clients receive profile summaries only. Tabby handles authentication. Use the returned `tab_id` for subsequent calls.
`ready` reports frontend readiness and `connected` reports whether the session is open. New tabs may still be connecting.
Use `reconnect_tab` for an existing disconnected tab.

A single teal terminal icon with a sparkle gently pulses after the tab title during MCP activity, even when multiple clients
read and write at the same time. Hover to see the clients and their operations. The icon fades out over three seconds after
the last call ends. It stays still when reduced motion is enabled. A command may still be running.

### Reading a selection, searching and waiting for output

All three tools require **Read terminal output** and respect the configured line limit. Each takes a `tab_id` and sends no commands.

- `read_selection` returns `has_selection: false` for an empty selection. Long selections keep the first lines and set `truncated`.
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

### Connection status, read sources and exit codes

- `list_tabs` includes the profile ID, group, `connected` and `pending_input`. The `ai_activity` field reports the active client, direction and elapsed milliseconds, with additional calls under `concurrent`. It is null when idle.
- `open_tab` prefers connected tabs across windows. Enable `reconnect_if_disconnected` to reconnect a reused tab or `wait_until_connected` to wait for the session. Both default to false. The default 30-second connection timeout leaves the tab open. Complete interactive authentication in Tabby when the status is `auth_required`.
- `read_terminal.source` defaults to `auto`. Choose `screen`, `scrollback`, `selection`, `incremental` (requires a `cursor`) or `last_command`. The last option uses shell boundaries when present. Its fallback starts after the last write and its wrapped rows, so later prompts may be included. Missing positions return `command_unavailable`.
- `search_terminal` accepts either `keyword` or a `patterns` array. Use `regex`, `ignore_case` and an `exclude` array to adjust matching. Set `scope` to `scrollback` (default), `screen` or `last_command`. Overlapping context is deduplicated. Set `count_only: true` for the total number of matching logical lines without their text.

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

For an interactive SSH session running Bash 4.4 or later without exit markers, back up `~/.bashrc`, append the following snippet and reconnect. It activates only when both `PS0` and `PROMPT_COMMAND` are empty, leaving existing hooks intact.

```bash
if [[ $- == *i* && -n ${SSH_TTY-} && -z ${PS0-} && -z ${PROMPT_COMMAND[*]-} ]]; then
    PS0='\[\e]133;C\a\]'
    PROMPT_COMMAND='printf "\033]133;D;%d\007" "$?"'
fi
```

### Terminal and file permissions

Under **Settings → Model permissions**, enable terminal reading, waiting for Enter, automatic Enter, uploads or
downloads as needed. These permissions apply to all tabs and are off by default. The default read limit is 200 lines.
Plugin settings are stored under `tabbyMcp` in Tabby’s `config.yaml`.

![Model permissions grouped into terminal operations and file transfer](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/permissions.png)

When `submit` is omitted or `false`, `write_terminal` types the command for review. If waiting for Enter is enabled, the
agent can call `await_enter` until you press Enter. Turn on **Allow the model to press Enter** (`allowAutoEnter`) and
confirm in the dialog to let the agent request `submit: true` in the same write. If the permission is off when the
command is written, `write_terminal` types it for you to submit manually. Every successful write returns
`auto_enter_allowed` with the permission at write time and `submitted` to indicate whether Enter was sent.
The waiting switch appears below the automatic Enter switch when automatic Enter is off.

Agent instructions ask for one short command when possible and at most three per write. Each pipeline stage and each
command inside an inline shell script counts separately.

For file transfers, provide `tab_id`, `local_path` and `remote_path` with the filenames and existing parent directories.
Successful transfers replace the target. A failed or cancelled download preserves the previous local file. Tabby’s
transfer list shows progress and speed and lets you cancel. To resume an interrupted upload, retry the same paths with
`resume: true`. The plugin verifies the remote prefix before appending. `bytes_transferred` counts the bytes sent by
that call.

### Shared skills

Open **Skill management** to browse, search, preview and edit Markdown. The tree starts with the files and folders
inside `skills`. Select **Create** at the top or in a folder’s context menu and choose the parent folder in the dialog.
For a Markdown file, entering `Debian` creates `Debian.md` in that folder. Asking an agent to save a skill named
`Debian` creates `Debian.md` at the root. Use an explicit path such as `Linux/Debian.md` to place it in a subfolder.

![Skill management with Linux/Debian.md selected in the resizable tree and its preview open](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/skills.png)

On Windows, all connected agents share `%APPDATA%\tabby\tabby-mcp-jc\skills\`. The MCP user guide (**MCP使用指南**) is
pinned to the top of the tree and protected from deletion. Agents read it at `SKILL.md`. Open the guide to edit its
content. Right-click its tree entry and choose **Restore default** to restore the bundled text.

Drag another node's handle to reorder it among its siblings. The order is saved automatically, and new nodes follow the
saved order. Use **Edit** to change its name or parent folder. The node type and Markdown file extension are fixed. You
can also delete these nodes and drag the divider to adjust the tree's width.

For each agent-proposed save, Tabby shows the caller, relative path, change description and diff. Saving requires your
approval. A rejected, cancelled or outdated proposal leaves the file intact. An upgrade automatically refreshes an
unmodified base guide. If both your guide and the bundled template have changed, you can keep yours or use the new
template.

### Command confirmation and whitelist

In **Whitelist**, **Confirm outside the whitelist** is on by default and applies to both typing and automatic
submission. When a submission needs approval, the dialog shows **Type and press Enter**. If the dialog opens in the
background, Tabby's taskbar icon flashes without taking focus. Returning to that window stops the flashing.
The 30-second countdown runs while the Tabby window is in the foreground. A timeout or client disconnect dismisses the
request without typing the command. `write_terminal` strips newlines and returns `pending_input` if the line already
contains unsubmitted text.

The **Whitelist** tab shows compact groups by command prefix. The regular expression group starts collapsed, and long
expressions wrap when expanded. When saving or matching a plain command rule, Tabby trims the ends and collapses
spaces and tabs between arguments. Spaces inside quotes are preserved.

![Compact whitelist groups with the regular expression section collapsed](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/whitelist.png)

Select **Test command** at the top right to see the matched rule for each segment and whether writing the command
would prompt for confirmation. For an unmatched segment, select **Add to whitelist** to review the suggested rule
before saving it.

![Command test dialog showing one matched Git command and an Add to whitelist action for the unmatched segment](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/command-test.png)

### Audit logs

**Logs** show the time, caller, tool, command and result. Times use the local time zone and the format
`yyyy-MM-dd HH:mm:ss`. Entries appear newest first. The default is 10 entries per page. Choose 20, 50 or 100, and filter
by keyword, caller or result. Select **Test whitelist** beside a written command to test it against the current rules.
Closing the dialog returns you to the same page and filters. In **Logs → Log settings**, toggle logging, view the file
path or set how many days to keep, including today (default 30). Saving a new period removes expired logs.
**Clear all logs** sits next to **Log settings** and asks for confirmation before deleting entries across all pages and filters.

![Paginated audit logs with execution times, caller and result filters, and Test whitelist actions](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/logs.png)

The toolbar button opens MCP settings. Use the service panel, the toolbar submenu, or the default `Ctrl-Shift-M`
shortcut to pause or resume. HTTP requests require Bearer authentication and an allowed Origin. Resetting the token
invalidates the old one immediately. Tabby updates matching Codex and Grok Build entries. Restart Claude Desktop and
update remote clients after a reset.

Clients must register their name with `initialize` before listing or calling tools. HTTP clients send the issued
`Mcp-Session-Id` on subsequent requests. A missing session ID returns HTTP 400. An expired or closed session returns
HTTP 404 and requires a new handshake. The audit log shows the client name declared during that session’s handshake.

## Development

Register protocol checks in `src/core/mcp-interceptors.ts`. HTTP, stdio and the window pipe run these checks in order
before dispatching a method. The first rejection stops the request.

Use Node.js 24, the pnpm version pinned in `package.json`, and stable Rust for development. Both `pnpm test` and
`pnpm build` compile the local Claude bridge first. On Linux, install the musl target for your architecture.
Plugin users do not need these build tools.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Before publishing, `prepublishOnly` runs `node scripts/build-shim.mjs --all` for Windows, macOS and Linux on x64 and ARM64.
On a Windows release machine, install the six targets listed in that script with `rustup target add`, the x64 and ARM64
MSVC build tools, and the Windows SDK. Cross-compiling for macOS uses Zig and cargo-zigbuild. Put them on PATH or run
`python -m pip install --target build/zig-sdk ziglang` and `python -m pip install --target build/zig-tools --no-deps cargo-zigbuild`.
To build a single target, run a command such as `pnpm build:shim linux-arm64`. The package retains `dist/shim.js` for legacy configurations.

Start Tabby with `TABBY_PLUGINS` pointing to this repository to load the local build. Runtime styles use Tabby and
Bootstrap CSS variables. `src/styles/tabby-theme-vars.css` provides editor references.

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
