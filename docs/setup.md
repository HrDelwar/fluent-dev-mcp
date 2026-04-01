# fluent-dev-mcp — Setup Guide

MCP server that gives Claude Code direct access to WordPress + Fluent plugin ecosystem (database, WP-CLI, error logs, write operations).

**52 tools, 65+ actions** across FluentForm, Fluent Community, Fluent Cart, Fluent Player, FluentCRM, Fluent SMTP.

---

## Requirements

| Requirement | Check Command |
|------------|---------------|
| Node.js ≥ 18 | `node --version` |
| WP-CLI | `wp --version` |
| MySQL/MariaDB running | `wp db check --path=/your/wp` |
| WordPress site accessible locally | `wp option get siteurl --path=/your/wp` |
| Fluent plugins installed | `wp plugin list --path=/your/wp` |

---

## Quick Setup (5 minutes)

### 1. Clone & Install

```bash
git clone <repo-url> fluent-dev-mcp
cd fluent-dev-mcp
npm install
```

### 2. Configure Your Local Paths

Copy the example env file and edit it:

```bash
cp .env.example .env
```

Edit `.env` with your paths:

```bash
# Mac (Valet/Herd/MAMP)
WP_PATH=/Users/yourname/Sites/wordpress
PLUGINS_PATH=/Users/yourname/Sites/plugins
WP_CLI_PATH=/usr/local/bin/wp

# Linux (Docker/LAMP)
WP_PATH=/var/www/html
PLUGINS_PATH=/var/www/html/wp-content/plugins
WP_CLI_PATH=/usr/local/bin/wp

# Windows (WSL + Local WP)
WP_PATH=/mnt/c/Users/yourname/Local Sites/mysite/app/public
PLUGINS_PATH=/mnt/c/Users/yourname/plugins
WP_CLI_PATH=/usr/local/bin/wp
```

> **Tip:** Run `which wp` to find your WP-CLI path.

### 3. Test the Server

```bash
node server.js
```

If it starts without errors, press `Ctrl+C` to stop.

### 4. Connect to Claude Code

**Option A — Project-level** (recommended):

Create `.mcp.json` in your project root (where you run `claude`):

```json
{
  "mcpServers": {
    "fluent-dev": {
      "type": "stdio",
      "command": "node",
      "args": ["/full/path/to/fluent-dev-mcp/server.js"]
    }
  }
}
```

**Option B — Global** (available in all projects):

```bash
claude mcp add fluent-dev node /full/path/to/fluent-dev-mcp/server.js
```

**Option C — With CLI args** (override .env per project):

```json
{
  "mcpServers": {
    "fluent-dev": {
      "type": "stdio",
      "command": "node",
      "args": [
        "/full/path/to/fluent-dev-mcp/server.js",
        "--wp-path=/var/www/staging",
        "--plugins-path=/var/www/staging/wp-content/plugins"
      ]
    }
  }
}
```

### 5. Restart Claude Code

```bash
claude
```

### 6. Verify

Type in Claude Code:

```
Show me all FluentForm forms
```

If it calls `ff_forms` and returns your forms — you're set.

---

## Multi-Site Setup (Optional)

If you work with multiple WordPress sites (dev, testing, staging), create `config.json` to switch between them **mid-session** without restarting Claude Code.

```bash
cp config.example.json config.json
```

Edit `config.json`:

```json
{
  "sites": {
    "fresh": {
      "wpPath": "/Users/you/Sites/fresh",
      "pluginsPath": "/Users/you/Dev/Plugins"
    },
    "testing": {
      "wpPath": "/Users/you/Sites/testing",
      "pluginsPath": "/Users/you/Dev/Plugins"
    },
    "staging": {
      "wpPath": "/Users/you/Sites/staging",
      "pluginsPath": "/Users/you/Sites/staging/wp-content/plugins"
    }
  },
  "activeSite": "fresh",
  "wpCliPath": "/usr/local/bin/wp"
}
```

### Switch Sites Mid-Session

Inside Claude Code, just say:

```
Switch to testing site
```

Claude Code calls `wp_switch_site(site: "testing")` — all subsequent queries hit the testing database. No restart needed.

```
Compare form count on fresh vs testing
```

Claude Code switches between sites to query both and compare results.

### Set Default Site via CLI Arg

In `.mcp.json`, pass `--site=` to start on a specific site:

```json
{
  "mcpServers": {
    "fluent-dev": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/fluent-dev-mcp/server.js", "--site=staging"]
    }
  }
}
```

---

## Config Priority

Settings resolve in this order (first wins):

```
1. CLI args        --wp-path=/foo
2. Environment     WP_PATH=/foo (from system or .mcp.json env block)
3. .env file       WP_PATH=/foo
4. config.json     sites.activeSite.wpPath
5. Defaults        /Volumes/Dev/Projects/fresh
```

---

## Available Tools

### Read Tools (42)

| Module | Tools |
|--------|-------|
| **Core** (7) | `wp_cli`, `wp_db_query`, `wp_error_log`, `wp_cron`, `wp_site_info`, `wp_plugin_info`, `wp_switch_site` |
| **FluentForm** (6) | `ff_forms`, `ff_submissions`, `ff_payments`, `ff_integrations`, `ff_analytics`, `ff_logs` |
| **Community** (5) | `fcom_spaces`, `fcom_feeds`, `fcom_members`, `fcom_courses`, `fcom_notifications` |
| **Player** (2) | `fp_media`, `fp_analytics` |
| **Cart** (5) | `fcart_orders`, `fcart_products`, `fcart_customers`, `fcart_subscriptions`, `fcart_analytics` |
| **CRM** (3) | `fcrm_contacts`, `fcrm_campaigns`, `fcrm_automations` |
| **SMTP** (1) | `fsmtp_emails` |
| **Cross-plugin** (7) | `fluent_user_360`, `fluent_integrations_status`, `fluent_cart_community_sync`, `fluent_revenue_report`, `fluent_license_status`, `fluent_form_to_cart`, `fcom_media` |
| **Developer** (4) | `fluent_hooks`, `fluent_tables`, `fluent_audit`, `fluent_config` |

### Write Tools (5 tools, 36 actions)

| Tool | Actions |
|------|---------|
| **ff_write** (14) | create_form, create_form_with_fields, update_form_title, update_form_fields, duplicate_form, create_submission, update_submission_status, update_submission_response, delete_submission, update_form_meta, add_form_notification, add_form_confirmation, reset_form_analytics, update_scheduled_action |
| **ff_pro_write** (5) | create_transaction, update_transaction_status, create_subscription, update_subscription_status, add_integration_feed |
| **fp_write** (8) | create_media, update_media_source, update_meta, delete_meta, create_preset, add_layer, create_email_collection, clear_visits |
| **fcart_write** (4) | update_order_status, add_order_note, update_product_stock, update_customer_status |
| **fcom_write** (5) | update_post_status, delete_post, add_user_to_space, remove_user_from_space, update_space_status |

> All write tools require `confirm: true`. Claude Code will also prompt you before execution.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `Error: command not found: wp` | Install WP-CLI: `curl -O https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar && chmod +x wp-cli.phar && sudo mv wp-cli.phar /usr/local/bin/wp` |
| `Error: database connection` | Start MySQL/MariaDB. Check `wp-config.php` DB credentials. |
| `Error: table doesn't exist` | Plugin not activated — `wp plugin activate fluentform --path=/your/wp` |
| PHP deprecation warnings | Already filtered out by the server. If you still see them, update WP-CLI: `wp cli update` |
| MCP not showing in Claude Code | Ensure `.mcp.json` path is **absolute**. Restart Claude Code. |
| Wrong data / wrong site | Check `WP_PATH` in `.env`. Run `wp option get siteurl --path=$WP_PATH` to verify. |
| `Error: ETIMEDOUT` | WP-CLI command taking too long. Check if MySQL is responsive. |
| Write tool says "Set confirm: true" | All writes require explicit `confirm: true` parameter for safety. |

---

## Disable/Enable Per Session

Inside Claude Code, type `/mcp` to toggle `fluent-dev` on/off for the current session.

---

## Files Overview

```
fluent-dev-mcp/
├── server.js              ← Entry point
├── package.json
├── .env.example           ← Copy to .env, set your paths
├── config.example.json    ← Copy to config.json for multi-site (optional)
├── CLAUDE.md              ← Guidance for Claude Code
├── SETUP.md               ← This file
├── .gitignore             ← Ignores node_modules, .env, config.json
└── lib/
    ├── wp.js              ← Shared helpers, config loading, security
    ├── core/index.js      ← WordPress core tools
    ├── fluentform/index.js
    ├── community/index.js
    ├── player/index.js
    ├── cart/index.js
    ├── crm/index.js
    ├── smtp/index.js
    ├── cross/index.js     ← Cross-plugin + license + media tools
    ├── dev/index.js       ← Developer/debugging tools
    └── write/index.js     ← All write operations
```
