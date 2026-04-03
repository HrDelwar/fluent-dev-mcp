# fluent-dev-mcp — Team Setup Guide

Internal MCP server that gives Claude Code direct access to a local WordPress + Fluent plugin development environment: database queries, WP-CLI, error logs, PHP evaluation, pre-review checks, and write operations.

**74 tools, 65+ actions** across WordPress core, FluentForm, Fluent Community, Fluent Cart, Fluent Player, FluentCRM, Fluent SMTP, ACF, and developer workflows.

---

## Sharing This Repository

Share this project with the team through a public or private GitHub repository. Each teammate should clone the repo, install dependencies locally, and create their own machine-specific configuration.

Publish this folder to your GitHub repository, then teammates can install it with:

```bash
git clone <your-repo-url> fluent-dev-mcp
cd fluent-dev-mcp
npm install
```

Do not commit `.env`, `config.json`, `node_modules/`, credentials, or machine-specific paths.

## Requirements

| Requirement | Check Command |
|------------|---------------|
| Node.js ≥ 18 | `node --version` |
| WP-CLI | `wp --version` |
| MySQL/MariaDB running | `wp db check --path=/your/wp` |
| WordPress site accessible locally | `wp option get siteurl --path=/your/wp` |
| Fluent plugins installed | `wp plugin list --path=/your/wp` |

## Quick Setup

### 1. Clone & Install

```bash
git clone <your-repo-url> fluent-dev-mcp
cd fluent-dev-mcp
npm install
```

If the folder name is different after cloning, use that folder path in all examples below.

### 2. Configure Local Paths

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

Do not reuse another teammate's `.env`; these paths must match your own machine.

### 3. Test The Server

```bash
npm start
```

If it starts without errors, press `Ctrl+C` to stop.

### 4. Connect to Claude Code

**Option A — Project-level** (recommended):

Create `.mcp.json` in the WordPress/plugin project root where you run `claude`:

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

**Option B — Global** (available in all projects):

```bash
claude mcp add fluent-dev node /absolute/path/to/fluent-dev-mcp/server.js
```

**Option C — With CLI args** (override .env per project):

```json
{
  "mcpServers": {
    "fluent-dev": {
      "type": "stdio",
      "command": "node",
      "args": [
        "/absolute/path/to/fluent-dev-mcp/server.js",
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

### 7. Team Sanity Check

Run these checks before reporting setup issues:

```bash
node --version
wp --version
wp option get siteurl --path=/your/wp
npm run test:pre-review-smoke
```

Then ask Claude Code:

```
Show active WordPress site info
```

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
      "args": ["/absolute/path/to/fluent-dev-mcp/server.js", "--site=staging"]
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

### Read Tools (54)

| Module | Tools |
|--------|-------|
| **Core** (8) | `wp_cli`, `wp_db_query`, `wp_error_log`, `wp_cron`, `wp_site_info`, `wp_plugin_info`, `wp_switch_site`, `wp_eval` |
| **FluentForm** (8) | `ff_forms`, `ff_submissions`, `ff_payments`, `ff_integrations`, `ff_analytics`, `ff_logs`, `ff_permissions`, `ff_security` |
| **Community** (5) | `fcom_spaces`, `fcom_feeds`, `fcom_members`, `fcom_courses`, `fcom_notifications` |
| **Player** (2) | `fp_media`, `fp_analytics` |
| **Cart** (5) | `fcart_orders`, `fcart_products`, `fcart_customers`, `fcart_subscriptions`, `fcart_analytics` |
| **CRM** (3) | `fcrm_contacts`, `fcrm_campaigns`, `fcrm_automations` |
| **SMTP** (1) | `fsmtp_emails` |
| **Cross-plugin** (7) | `fluent_user_360`, `fluent_integrations_status`, `fluent_cart_community_sync`, `fluent_revenue_report`, `fluent_license_status`, `fluent_form_to_cart`, `fcom_media` |
| **ACF** (4) | `acf_fields`, `acf_values`, `ff_acf_mappings`, `ff_smartcodes` |
| **Developer** (11) | `fluent_hooks`, `fluent_tables`, `fluent_audit`, `fluent_config`, `fluent_rest_api`, `fluent_pre_review`, `fp_pre_review`, `ff_pre_review`, `fluent_pre_review_baseline`, `fp_pre_review_baseline`, `ff_pre_review_baseline` |

### Write-Capable Tools (20)

| Tool | Actions |
|------|---------|
| **Core** | `wp_error_log_write`, `wp_eval_unsafe` |
| **FluentForm** | `ff_form_write`, `ff_submission_write`, `ff_notification_write`, `ff_post_feed_write`, `ff_payment_write`, `ff_integration_write`, `ff_meta_write` |
| **Fluent Player** | `fp_media_write`, `fp_analytics_write` |
| **Fluent Cart** | `fcart_order_write`, `fcart_product_write`, `fcart_customer_write` |
| **fcom_post_create** | create feed post with optional media embed (YouTube, Vimeo, etc.) |
| **fcom_post_write** (2) | update_status, delete |
| **fcom_space_write** (1) | update_status |
| **fcom_member_write** (2) | add_to_space, remove_from_space |
| **ACF** | `acf_post_write`, `acf_user_write` |

> Write-capable tools require `confirm: true` or a similarly explicit write flag. `wp_eval_unsafe` runs unrestricted PHP and should be limited to trusted local/staging sites.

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
├── docs/setup.md          ← This file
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
    └── */write/           ← Feature-specific write operations
```
