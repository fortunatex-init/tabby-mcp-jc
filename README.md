# tabby-mcp-jc

[![version](https://img.shields.io/badge/version-0.5.0-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-CC%20BY--NC%204.0-green)](https://creativecommons.org/licenses/by-nc/4.0/)

[English](README.md) | [简体中文](README.zh-CN.md)

Connect Claude, Codex or Grok Build to your Tabby terminals. An agent can find a tab, read its output and type a command
for review. **By default, you press Enter.** You can also grant the agent permission to press Enter. The clients can
share Markdown skills and transfer files through an existing SSH session.

![MCP Server showing the local pipe, HTTP endpoint and network settings](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/overview.png)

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

![Codex selected with one local client configured and the HTTP endpoint available](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/clients.png)

| Client                       | Connection                                                                                                                                                                                          |
|------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Claude Desktop               | stdio through `node` and `dist/shim.js`. The shim reads the token from a local file.                                                                                                                |
| Codex                        | Streamable HTTP. **Connect** writes the URL and Bearer header to the Codex TOML configuration.                                                                                                      |
| Grok Build (formerly Cursor) | Streamable HTTP. **Connect** writes the URL and Bearer header to `~/.cursor/mcp.json`, the global path retained in the [official MCP documentation](https://docs.grok.com/build/agents-window/mcp). |
| Other clients                | Open **Clients → Other**, select a local, LAN or existing HTTPS tunnel address, and use **Copy connection prompt**. The copied prompt includes the token. Share it only with the intended client.   |

The HTTP listener runs inside Tabby and binds to `127.0.0.1` by default. The usual URL is `http://127.0.0.1:18765/mcp`.
Use the address shown in settings if the port is occupied. Windows using the same configuration share one listener.
Change the binding in **Settings → Advanced network**. **Restart MCP** restarts the current window’s MCP pipe and
refreshes its HTTP service. Loading an upgraded plugin requires restarting Tabby itself.

## MCP tools

| Tool             | What it does                                                                                                                                                 |
|------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `list_tabs`      | Lists local and SSH terminal tabs and their IDs.                                                                                                             |
| `read_terminal`  | Reads plain text. Pass the previous `cursor` to read new output. After a write, reading starts at the written line.                                          |
| `write_terminal` | Types a command for review by default. With permission, the agent can send `submit: true` to submit it immediately. Existing unsubmitted input is protected. |
| `await_enter`    | Waits up to about 30 seconds for your Enter key. Returns `submitted` or `timed_out`, with optional terminal output.                                          |
| `upload_file`    | Uploads one local file through the selected SSH tab’s SFTP connection. Supports verified resume.                                                             |
| `download_file`  | Downloads a remote file to the computer running Tabby.                                                                                                       |
| `list_skills`    | Lists shared Markdown files and folders.                                                                                                                     |
| `read_skill`     | Reads a Markdown file and its revision.                                                                                                                      |
| `save_skill`     | Proposes complete Markdown content and a change description for approval in Tabby.                                                                           |

### Terminal and file permissions

Under **Settings → Model permissions**, enable terminal reading, waiting for Enter, automatic Enter, uploads or
downloads as needed. These permissions apply to all tabs and are off by default. The default read limit is 200 lines.
Plugin settings are stored under `tabbyMcp` in Tabby’s `config.yaml`.

![Model permissions for reading, waiting for Enter, uploading and downloading](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/permissions.png)

When `submit` is omitted or `false`, `write_terminal` types the command for review. If waiting for Enter is enabled, the
agent can call `await_enter` until you press Enter. Turn on **Allow the model to press Enter** (`allowAutoEnter`) and
confirm in the dialog to let the agent request `submit: true` in the same write. Turning the permission off takes effect
immediately. Subsequent automatic submission requests return `auto_enter_disabled` without sending any text or
keystrokes.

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

![Shared skill tree with Debian.md selected and its Markdown preview open](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/skills.png)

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

### Command confirmation and audit

In **Whitelist**, **Confirm outside the whitelist** is on by default and applies to both typing and automatic
submission. When a submission needs approval, the dialog shows **Type and press Enter**. The 30-second countdown runs
while the Tabby window is in the foreground. A timeout or client disconnect dismisses the request without typing the
command. `write_terminal` strips newlines and returns `pending_input` if the line already contains unsubmitted text.

The **Whitelist** tab groups commands by prefix. The regular expression group starts collapsed, and long expressions
wrap when expanded. Plain command rules trim leading and trailing whitespace and collapse spaces and tabs between
arguments. Spaces inside quotes are part of the argument. Select **Test command** at the top right to see which rule
matches each segment and whether a write would prompt for confirmation. For an unmatched command segment, select **Add
to whitelist** to review and save the suggested rule.

**Logs** show execution time in the local time zone as `yyyy-MM-dd HH:mm:ss`. Select **Test whitelist** beside a written
command to open the dialog with the original command and its current matches. Closing the dialog returns you to the same
page and filters.

The toolbar button opens MCP settings. Use the service panel, the toolbar submenu, or the default `Ctrl-Shift-M`
shortcut to pause or resume. **Logs → Log settings** contains the audit switch, file path and retention information.
Entries appear newest first. The default is 10 entries per page. You can choose 20, 50, or 100 and filter by keyword,
caller, or result. HTTP requests require Bearer authentication and an allowed Origin. Resetting the token invalidates
the old one immediately. Tabby updates matching Codex and Grok Build entries. Restart Claude Desktop and update remote
clients after a reset.

Clients must register their name with `initialize` before listing or calling tools. HTTP clients send the issued
`Mcp-Session-Id` on subsequent requests. A missing session ID returns HTTP 400. An expired or closed session returns
HTTP 404 and requires a new handshake. The audit log shows the client name declared during that session’s handshake.

## Development

Register protocol checks in `src/core/mcp-interceptors.ts`. HTTP, stdio and the window pipe run these checks in order
before dispatching a method. The first rejection stops the request.

Use Node.js 24 and the pnpm version pinned in `package.json` to build the plugin. The Claude Desktop stdio shim also
requires local Node.js. Codex and Grok Build connect through Tabby’s built-in HTTP listener.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Start Tabby with `TABBY_PLUGINS` pointing to this repository to load the local build. Runtime styles use Tabby and
Bootstrap CSS variables. `src/styles/tabby-theme-vars.css` provides editor references.

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
