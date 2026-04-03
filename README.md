# fluent-dev-mcp

MCP server for Claude Code that connects to a local WordPress development site and the Fluent plugin ecosystem. It provides database inspection, WP-CLI access, error logs, PHP evaluation, REST API calls, pre-review checks, and controlled write tools.

## What It Includes

- 74 MCP tools across WordPress core, FluentForm, Fluent Community, Fluent Cart, Fluent Player, FluentCRM, Fluent SMTP, ACF, and developer workflows.
- Read tools for forms, submissions, orders, products, members, media, campaigns, logs, hooks, tables, and cross-plugin user views.
- Write-capable tools for local testing, all requiring `confirm: true` or an explicit write flag.
- Multi-site configuration with mid-session switching via `wp_switch_site`.

## Requirements

- Node.js 18 or newer
- WP-CLI
- A local WordPress site with MySQL/MariaDB running
- Fluent plugins installed on the target site
- Claude Code with MCP support

## Quick Setup

Clone the repository and install dependencies:

```bash
git clone <your-repo-url> fluent-dev-mcp
cd fluent-dev-mcp
npm install
```

Create local configuration:

```bash
cp .env.example .env
```

Edit `.env` with your machine-specific paths:

```bash
WP_PATH=/Users/yourname/Sites/wordpress
PLUGINS_PATH=/Users/yourname/Sites/plugins
WP_CLI_PATH=/usr/local/bin/wp
```

Test the server:

```bash
npm start
```

If it starts without errors, stop it with `Ctrl+C`.

## Connect Claude Code

Create `.mcp.json` in the WordPress/plugin project where you run `claude`:

```json
{
  "mcpServers": {
    "fluent-dev": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/fluent-dev-mcp/server.js"]
    }
  }
}
```

Restart Claude Code, then ask:

```text
Show active WordPress site info
```

## Important Files

- [docs/setup.md](docs/setup.md) — full team setup guide
- [docs/tools-reference.md](docs/tools-reference.md) — complete 74-tool inventory
- [docs/write-tools.md](docs/write-tools.md) — write-capable tool examples
- [docs/examples.md](docs/examples.md) — development workflows
- [docs/architecture.md](docs/architecture.md) — internal architecture

## Safety Notes

Do not commit `.env`, `config.json`, or local credentials. Write tools require explicit confirmation. `wp_eval_unsafe` runs unrestricted PHP and should only be used on trusted local or staging sites.
