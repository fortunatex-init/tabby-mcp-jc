# tabby-mcp-jc

[![version](https://img.shields.io/badge/version-0.4.1-blue)](https://www.npmjs.com/package/tabby-mcp-jc)
[![npm downloads](https://img.shields.io/npm/dm/tabby-mcp-jc.svg)](https://www.npmjs.com/package/tabby-mcp-jc)
[![Tabby](https://img.shields.io/badge/Tabby-plugin-4a90d9)](https://tabby.sh/)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-8a63d2)](https://modelcontextprotocol.io/)
[![license](https://img.shields.io/badge/license-CC%20BY--NC%204.0-green)](https://creativecommons.org/licenses/by-nc/4.0/)

[English](README.md) | [简体中文](README.zh-CN.md)

Connect Claude, Codex or Grok Build to your Tabby terminals. An agent can find a tab, read its output and type a command for review. **You press Enter in Tabby to run it.** The clients can also share Markdown skills and transfer files through an existing SSH session.

![MCP Server showing the local pipe, HTTP endpoint and network settings](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/overview.png)

## Install and connect

1. In [Tabby](https://tabby.sh/), open **Settings → Plugins**, search for `tabby-mcp-jc`, and install it. Restart Tabby after installing or upgrading.
2. Open **Settings → MCP Server → Clients**. Choose **Claude**, **Codex** or **Grok Build** and click **Connect**. Tabby backs up the configuration file before writing and asks before replacing an existing `tabby-mcp-jc` entry.
3. Restart Claude Desktop or refresh MCP in Codex or Grok Build. Ask the agent to list your Tabby tabs to check the connection.

A filled circle means the local client is configured. An empty circle means it can be connected. **Other** uses a diamond to show whether the HTTP endpoint is available. The count above the clients shows how many of the three local clients are configured.

![Codex selected with one local client configured and the HTTP endpoint available](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/clients.png)

| Client | Connection |
| --- | --- |
| Claude Desktop | stdio through `node` and `dist/shim.js`. The shim reads the token from a local file. |
| Codex | Streamable HTTP. **Connect** writes the URL and Bearer header to the Codex TOML configuration. |
| Grok Build (formerly Cursor) | Streamable HTTP. **Connect** writes the URL and Bearer header to `~/.cursor/mcp.json`, the global path retained in the [official MCP documentation](https://docs.grok.com/build/agents-window/mcp). |
| Other clients | Open **Clients → Other**, select a local, LAN or existing HTTPS tunnel address, and use **Copy connection prompt**. The copied prompt includes the token. Share it only with the intended client. |

The HTTP listener runs inside Tabby and binds to `127.0.0.1` by default. The usual URL is `http://127.0.0.1:18765/mcp`. Use the address shown in settings if the port is occupied. Windows using the same configuration share one listener. **Restart** restarts the current window’s MCP pipe and refreshes its HTTP service. Loading an upgraded plugin requires restarting Tabby itself.

## MCP tools

| Tool | What it does |
| --- | --- |
| `list_tabs` | Lists local and SSH terminal tabs and their IDs. |
| `read_terminal` | Reads plain text. Pass the previous `cursor` to read new output. After a write, reading starts at the written line. |
| `write_terminal` | Types the proposed command for you to review. Existing unsubmitted input is protected. |
| `await_enter` | Waits up to about 30 seconds for your Enter key. Returns `submitted` or `timed_out`, with optional terminal output. |
| `upload_file` | Uploads one local file through the selected SSH tab’s SFTP connection. Supports verified resume. |
| `download_file` | Downloads a remote file to the computer running Tabby. |
| `list_skills` | Lists shared Markdown files and folders. |
| `read_skill` | Reads a Markdown file and its revision. |
| `save_skill` | Proposes complete Markdown content and a change description for approval in Tabby. |

### Terminal and file permissions

Under **Settings → Model permissions**, enable terminal reading, waiting for Enter, uploads or downloads as needed. All four are off by default. The default read limit is 200 lines. Plugin settings are stored under `tabbyMcp` in Tabby’s `config.yaml`.

![Model permissions for reading, waiting for Enter, uploading and downloading](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/permissions.png)

After writing a command, the agent calls `await_enter` while you review the line. Agent instructions ask for one short command when possible and at most three per write. Each pipeline stage and each command inside an inline shell script counts separately.

For file transfers, provide `tab_id`, `local_path` and `remote_path` with the filenames and existing parent directories. Successful transfers replace the target. A failed or cancelled download preserves the previous local file. Tabby’s transfer list shows progress and speed and lets you cancel. To resume an interrupted upload, retry the same paths with `resume: true`. The plugin verifies the remote prefix before appending. `bytes_transferred` counts the bytes sent by that call.

### Shared skills

Open **Skill management** to browse, search, preview and edit Markdown. The tree starts with the files and folders inside `skills`. Right-click a folder or the blank area below the tree and choose **Create**. The blank area defaults to the root folder, and you can change the parent folder in the dialog. For a Markdown file, entering `Debian` creates `Debian.md` in that folder. Asking an agent to save a skill named `Debian` creates `Debian.md` at the root. Use an explicit path such as `Linux/Debian.md` to place it in a subfolder.

![Shared skill tree with Debian.md selected and its Markdown preview open](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/skills.png)

On Windows, all connected agents share `%APPDATA%\tabby\tabby-mcp-jc\skills\`. The MCP user guide (**MCP使用指南**) is pinned to the top of the tree and protected from deletion. Agents read it at `SKILL.md`. Open the guide to edit its content. Right-click its tree entry and choose **Restore default** to restore the bundled text.

Drag another node's handle to reorder it among its siblings. The order is saved automatically, and new nodes follow the saved order. Use **Edit** to change its name or parent folder. The node type and Markdown file extension are fixed. You can also delete these nodes and drag the divider to adjust the tree's width.

For each agent-proposed save, Tabby shows the caller, relative path, change description and diff. Saving requires your approval. A rejected, cancelled or outdated proposal leaves the file intact. An upgrade automatically refreshes an unmodified base guide. If both your guide and the bundled template have changed, you can keep yours or use the new template.

### Command confirmation and audit

By default, a command outside the whitelist opens a confirmation dialog. The 30-second countdown runs while the Tabby window is in the foreground. A timeout or client disconnect dismisses the request without typing the command. `write_terminal` strips newlines and returns `pending_input` if the line already contains unsubmitted text.

![Command whitelist with editable rules and line numbers](https://raw.githubusercontent.com/fortunatex-init/tabby-mcp-jc/master/docs/screenshots/v0.4.0/en/whitelist.png)

The toolbar button opens MCP settings. Its submenu and the default `Ctrl-Shift-M` shortcut let you pause or resume the service. Open **Recent calls** to review the audit log. HTTP requests require Bearer authentication and an allowed Origin. Resetting the token invalidates the old one immediately. Tabby updates matching Codex and Grok Build entries. Restart Claude Desktop and update remote clients after a reset.

## Development

Use Node.js 24 and the pnpm version pinned in `package.json` to build the plugin. The Claude Desktop stdio shim also requires local Node.js. Codex and Grok Build connect through Tabby’s built-in HTTP listener.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Start Tabby with `TABBY_PLUGINS` pointing to this repository to load the local build. Runtime styles use Tabby and Bootstrap CSS variables. `src/styles/tabby-theme-vars.css` provides editor references.

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
