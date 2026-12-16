# Tabby MCP

[![version](https://img.shields.io/badge/version-0.7.2-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-CC%20BY--NC%204.0-green)](https://creativecommons.org/licenses/by-nc/4.0/)

**English** · [简体中文](README.zh-CN.md) · [Quick start](#install-and-connect) · [Examples](#example-prompts) · [Permissions](#terminal-and-file-permissions) · [MCP tools](#mcp-tools) · [Development](#development)

Connect **Claude Desktop, Codex or Grok Build** to your open [Tabby](https://tabby.sh/) terminals with `tabby-mcp-jc`.
Tabby handles SSH authentication. Your assistant can read output with your permission and type a command for review.
**By default, you press Enter to run it.**

[![Codex finds a port conflict in the staging SSH tab. The user reviews the command in Tabby and presses Enter to identify the process.](docs/media/port-3000.gif)](https://youtu.be/LVzqlR21O1w)

[**Watch the one-minute demo on YouTube**](https://youtu.be/LVzqlR21O1w) · English narration · English and Chinese captions

In this simulated SSH session, Codex traces a startup failure to a Node.js process already listening on port 3000.

## Install and connect

1. **Install the plugin.** In Tabby, open **Settings → Plugins**, search for `tabby-mcp-jc` and install it. Restart Tabby after installing or upgrading.
2. **Connect a client.** Open **Settings → MCP Server → Clients**, select Claude, Codex or Grok Build and click **Connect**. The plugin backs up the configuration file and asks before replacing an existing entry.
3. **Refresh the client.** Restart Claude Desktop or refresh MCP in Codex or Grok Build. Open a terminal tab in Tabby and ask your assistant to list the tabs.

> List my open Tabby terminals. Show the name and connection status of each tab. Don't run any commands.

To try the demo, enable **Read terminal output** under **MCP Server → Settings → Model permissions**.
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
| Other clients | Open **Clients → Other**, select a local, LAN or existing HTTPS tunnel address, and use **Copy setup instructions with Token**. The copied instructions include the token. Share them only with the intended client. |

A filled circle means the local client is configured. An empty circle means it can be connected. **Other** uses a
diamond to show whether the HTTP endpoint is available. The count above the clients shows how many of the three local
clients are configured.

![Codex connected to Tabby over Streamable HTTP](docs/screenshots/v0.7.2/en/clients.png)

**Migrating an existing Claude setup** takes one configuration update. Choose **Clients → Claude → Update configuration**,
confirm the backup and replacement, then restart Claude. The existing `node dist/shim.js` setup keeps working until you switch.
Tabby updates the native program in the plugin data directory's `bin` folder on startup without rewriting Claude's configuration.
Start Tabby and check that its HTTP listener is running before connecting Claude. Reconnect MCP in Claude after a service
restart or to refresh the tool list.

</details>

<details>
<summary>Network, Bearer tokens and HTTP sessions</summary>

The HTTP listener runs inside Tabby and binds to `127.0.0.1` by default. The usual URL is `http://127.0.0.1:18765/mcp`.
Use the address shown in settings if the port is occupied. Windows using the same configuration share one listener.
In **Clients → Network and credentials**, choose **Local only** or **LAN** and view, copy, or reset the shared Bearer token.
Changing the scope restarts the HTTP listener. Local clients still use `127.0.0.1`. **Restart MCP** restarts the current window’s MCP pipe and
refreshes its HTTP service. Loading an upgraded plugin requires restarting Tabby itself.

HTTP requests require Bearer authentication and an allowed Origin. Resetting the token invalidates it immediately. Tabby updates matching Codex and Grok Build entries. Restart Claude Desktop and update remote clients after a reset.

Clients must register their name with `initialize` before listing or calling tools. HTTP clients send the issued
`Mcp-Session-Id` on subsequent requests. A missing session ID returns HTTP 400. An expired or closed session returns
HTTP 404 and requires a new handshake. The audit log shows the client name declared during that session’s handshake.

</details>

### Terminal and file permissions

In **Settings → Model permissions**, terminal reading, waiting for Enter, automatic Enter, uploads and downloads are all off by default. Each setting applies to **all tabs**. The default read limit is 200 lines per call. Tabby stores these settings under `tabbyMcp` in `config.yaml`.

<details>
<summary>How typing, waiting and automatic Enter work</summary>

![Read terminal output enabled with automatic Enter off](docs/screenshots/v0.7.2/en/permissions.png)

When `submit` is omitted or `false`, `write_terminal` types the command for review. If waiting for Enter is enabled, the
agent can call `await_enter` until you press Enter. Turn on **Allow the model to press Enter** (`allowAutoEnter`) and
confirm in the dialog to let the agent request `submit: true` in the same write. If the permission is off when the
command is written, `write_terminal` types it for you to submit manually. Every successful write returns
`auto_enter_allowed` with the permission at write time and `submitted` to indicate whether Enter was sent.
The **Wait for you to press Enter** switch appears when automatic Enter is off.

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

![Tabby asks before typing an lsof command in the staging SSH tab](docs/screenshots/v0.7.2/en/approval.png)

The **Whitelist** tab shows compact groups by command prefix. The regular expression group starts collapsed, and long
expressions wrap when expanded. When saving or matching a plain command rule, Tabby trims the ends and collapses
spaces and tabs between arguments. Spaces inside quotes are preserved.

Select **Test command** at the top right to see the matched rule for each segment and whether writing the command
would prompt for confirmation. For an unmatched segment, select **Add to whitelist** to review the suggested rule
before saving it.

Screenshots from v0.5.0 · [Whitelist](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/whitelist.png) · [Test command](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/command-test.png)

</details>

### Shared skills

Clients share Markdown files in **Skill management**. For every proposed save, Tabby shows the caller, path, explanation and diff.
You decide whether to save. Rejecting, cancelling or receiving an outdated revision leaves the file intact.

<details>
<summary>Organize skills and restore the built-in guide</summary>

Open **Skill management** to browse, search, preview and edit Markdown. The tree starts with the files and folders
inside `skills`. Select **Create** at the top or in a folder’s context menu and choose the parent folder in the dialog.
For a Markdown file, entering `Debian` creates `Debian.md` in that folder. Asking an agent to save a skill named
`Debian` creates `Debian.md` at the root. Use an explicit path such as `Linux/Debian.md` to place it in a subfolder.

On Windows, all connected agents share `%APPDATA%\tabby\tabby-mcp-jc\skills`. The MCP user guide (**MCP使用指南**) is
pinned to the top of the tree and protected from deletion. Agents read it at `SKILL.md`. Open the guide to edit its
content. Right-click its tree entry and choose **Restore default** to restore the bundled text.

Drag another node's handle to reorder it among its siblings. The order is saved automatically, and new nodes follow the
saved order. Use **Edit** to change its name or parent folder. The node type and Markdown file extension are fixed. You
can also delete these nodes and drag the divider to adjust the tree's width.

An upgrade refreshes an unmodified guide automatically. If both your copy and the bundled guide have changed, choose which version to keep.

[Skill tree and Markdown preview in v0.5.0](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.5.0/en/skills.png)

</details>

### Audit logs

Open **Logs** to see who called each tool, when it ran, the command and the result.
Filter by keyword, caller or result. **Test whitelist** checks a recorded command against the current rules without running it.

<details>
<summary>Pagination, log retention and deletion</summary>

Entries appear newest first in local time (`yyyy-MM-dd HH:mm:ss`). The default page size is 10. You can also choose 20, 50 or 100. Closing the whitelist test keeps your current page and filters.

In **Logs → Log settings**, toggle logging, view the file path or set how many days to keep, including today (default 30). Saving a new period removes expired logs. **Clear all logs** asks for confirmation before deleting entries across all pages and filters.

![Log of the sample session with the client, command and result for each call](docs/screenshots/v0.7.2/en/audit.png)

</details>

## MCP tools

Start with `list_tabs` and pass the chosen tab’s ID as `tab_id`. To open a saved profile, use `list_profiles` and `open_tab`.

| Tool | What it does |
| --- | --- |
| `list_tabs` | Lists local and SSH terminal tabs and their IDs. |
| `list_profiles` | Lists local and SSH profile IDs, names, groups, types and open status. |
| `open_tab` | Opens a saved profile by ID, reusing an existing tab by default. |
| `reconnect_tab` | Reconnects a disconnected tab using Tabby’s built-in reconnect feature and keeps the same tab ID. |
| `read_terminal` | Reads plain text. Pass the previous `cursor` to read new output. After a write, reading starts at the written line. |
| `read_selection` | Reads the tab’s selected text with indentation preserved, without accessing the clipboard. |
| `search_terminal` | Searches by keyword or pattern and returns matching lines with context or a count. |
| `await_output` | Waits for a match, new output, inactivity, disconnection, an alternate screen exit or command completion. |
| `write_terminal` | Types a command for review by default. With permission, the agent can send `submit: true` to submit it immediately. Existing unsubmitted input is protected. |
| `await_enter` | Waits up to about 30 seconds for your Enter key. Returns `submitted` or `timed_out`, with optional terminal output. |
| `upload_file` | Uploads one local file through the selected SSH tab’s SFTP connection. Supports verified resume. |
| `download_file` | Downloads a remote file to the computer running Tabby. |
| `list_skills` | Lists shared Markdown files and folders. |
| `read_skill` | Reads a Markdown file and its revision. |
| `save_skill` | Proposes complete Markdown content and a change description for approval in Tabby. |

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

<details>
<summary>Selection limits, search options and a build example</summary>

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

</details>

### Connection status, read sources and exit codes

<details>
<summary>Tab status, reconnect options and output sources</summary>

- `list_tabs` includes the profile ID, group, `connected` and `pending_input`. The `ai_activity` field reports the active client, direction and elapsed milliseconds, with additional calls under `concurrent`. It is null when idle.
- `open_tab` prefers connected tabs across windows. Enable `reconnect_if_disconnected` to reconnect a reused tab or `wait_until_connected` to wait for the session. Both default to false. The default 30-second connection timeout leaves the tab open. Complete interactive authentication in Tabby when the status is `auth_required`.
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
```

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

</details>

## License

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
