# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

**fluent-dev-mcp** is an MCP (Model Context Protocol) server that gives Claude Code direct access to WordPress and the Fluent plugin ecosystem — database queries, WP-CLI, error logs, PHP evaluation, pre-review checks, and write operations.

## Run / Test

```bash
npm install                    # Install dependencies
node server.js                 # Start MCP server (stdio transport)
```

Config sources (priority order): CLI args → env vars → `.env` file → `config.json` → defaults.
- `.env` — Single site setup (WP_PATH, PLUGINS_PATH, WP_CLI_PATH, PHP_PATH)
- `config.json` — Multi-site setup with mid-session switching via `wp_switch_site` tool

## Architecture

```
server.js           ← Entry point, registers all tool modules
lib/wp.js           ← Shared: wpCli(), dbQuery(), escSql(), escShellArg(), table prefix helpers
lib/core/           ← WordPress core: wp_cli, wp_db_query, wp_error_log, wp_cron, wp_site_info, wp_plugin_info, wp_switch_site, wp_eval, wp_eval_unsafe
lib/fluentform/     ← FluentForm: ff_forms, ff_submissions, ff_payments, ff_integrations, ff_analytics, ff_logs
lib/community/      ← Fluent Community: fcom_spaces, fcom_feeds, fcom_members, fcom_courses, fcom_notifications
lib/player/         ← Fluent Player: fp_media, fp_analytics
lib/cart/           ← Fluent Cart: fcart_orders, fcart_products, fcart_customers, fcart_subscriptions, fcart_analytics
lib/crm/            ← FluentCRM: fcrm_contacts, fcrm_campaigns, fcrm_automations
lib/smtp/           ← Fluent SMTP: fsmtp_emails
lib/cross/          ← Cross-plugin: fluent_user_360, fluent_integrations_status, fluent_cart_community_sync, fluent_revenue_report, fluent_license_status, fluent_form_to_cart, fcom_media
lib/dev/            ← Developer: fluent_hooks, fluent_tables, fluent_audit, fluent_config
lib/*/write/        ← Feature-specific write operations such as ff_form_write, fp_media_write, fcart_order_write, acf_post_write
lib/community/write/ ← Community writes: fcom_post_create, fcom_post_write, fcom_space_write, fcom_member_write
```

## Key Patterns

- **Security**: All string inputs escaped via `escSql()` before SQL interpolation. Shell args escaped via `escShellArg()`. WP-CLI has a blocklist for destructive commands. Read-only SQL enforced with semicolon rejection.
- **Table prefix**: Dynamic via `getTablePrefix()` → `t("tablename")` helper. Never hardcode `wp_`.
- **Write tools**: Require `confirm: true` param. Claude Code's permission system prompts the user before execution.
- **Error isolation**: Multi-query tools use `safeSection()` wrapper — one failing query doesn't break the whole response.
- **Adding a new tool**: Create a function in the appropriate module, register it on the `server` object passed to the register function. Use `z` for input schema, `ok()`/`err()` for responses.

## Database Table Prefixes

| Plugin | Table Prefix | Example |
|--------|-------------|---------|
| FluentForm | `fluentform_` | `wp_fluentform_forms` |
| Fluent Community | `fcom_` | `wp_fcom_spaces` |
| Fluent Cart | `fct_` | `wp_fct_orders` |
| Fluent Player | `flp_` | `wp_flp_visits` |
| FluentCRM | `fc_` | `wp_fc_subscribers` |
| Fluent SMTP | `fsmpt_` | `wp_fsmpt_email_logs` |
