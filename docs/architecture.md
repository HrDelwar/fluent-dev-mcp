# Architecture

## How It Works

```
Claude Code ←→ MCP Protocol (stdio) ←→ fluent-dev-mcp ←→ WP-CLI / MySQL
```

1. Claude Code sends a tool call via MCP stdio transport
2. `server.js` routes it to the appropriate tool handler
3. The handler builds a SQL query or WP-CLI command
4. `wpCli()` or `dbQuery()` executes it via `execSync`
5. Result is returned to Claude Code as text

## File Structure

```
server.js                  ← Registers all modules, starts MCP server
lib/
├── wp.js                  ← Config loading, helpers, security functions
├── core/index.js          ← WordPress core tools (7) — includes wp_switch_site
├── fluentform/index.js    ← FluentForm read tools (6)
├── community/index.js     ← Fluent Community read tools (5)
├── player/index.js        ← Fluent Player read tools (2)
├── cart/index.js          ← Fluent Cart read tools (5)
├── crm/index.js           ← FluentCRM read tools (3)
├── smtp/index.js          ← Fluent SMTP read tools (1)
├── cross/index.js         ← Cross-plugin tools (7)
├── dev/index.js           ← Developer tools (4)
└── write/index.js         ← Write operations for all plugins (5 tools, 36 actions)
```

## Config Loading

`lib/wp.js` loads configuration in priority order:

```
CLI args (--wp-path=...)  →  env vars  →  .env file  →  config.json  →  defaults
```

## Multi-Site Switching

When `config.json` defines multiple sites, the server maintains a switchable active site:

```
wp_switch_site(site: "testing")  →  all tools now query the testing site
wp_switch_site(site: "fresh")    →  back to fresh
```

How it works:
- Each site has its own `wpPath`, `pluginsPath`, and cached `tablePrefix`
- `wpCli()`, `dbQuery()`, `t()`, `getWpPath()` all read from the active site
- Table prefix cache resets on switch (re-detected from the new site)
- `wp_site_info` shows all available sites and which is active

Without `config.json`, a single "default" site is created from `.env` values. Site switching is unavailable but everything else works normally.

## Adding a New Tool

1. Choose the module (`lib/fluentform/`, `lib/cart/`, etc.)
2. Add a `server.tool()` call inside the register function:

```javascript
server.tool(
  "tool_name",                        // MCP tool name
  "Human description of what it does", // Shown to Claude
  {
    action: z.enum(["action1", "action2"]),  // Zod schema for input
    param: z.string().optional(),
  },
  async ({ action, param }) => {      // Handler
    switch (action) {
      case "action1":
        return ok(dbQuery(`SELECT ...`));
      case "action2":
        return ok(dbQuery(`SELECT ...`));
      default:
        return err(`Unknown action: ${action}`);
    }
  }
);
```

3. Register the new module in `server.js` if it's a new file.

## Security Model

### SQL Injection Prevention
- `escSql(value)` — Escapes `'`, `"`, `\`, null bytes, control characters
- `safeInt(value)` — Validates and clamps integers
- `safeIdentifier(value)` — Strips non-alphanumeric characters
- `safeDate(value)` — Validates YYYY-MM-DD format
- `dbQuerySafe(sql)` — Rejects semicolons and non-SELECT queries

### Command Injection Prevention
- `escShellArg(value)` — Wraps in single quotes with proper escaping
- WP-CLI blocklist prevents destructive commands
- Plugin names sanitized via `safeIdentifier()`

### Write Safety
- All write tools require `confirm: true` parameter
- Claude Code's permission system prompts user before execution
- Write queries use `dbQuery()` (no additional read-only check)

## Table Prefix Handling

Never hardcode `wp_`. Always use:

```javascript
import { t } from "../wp.js";

// t("fluentform_forms") → "wp_fluentform_forms"
dbQuery(`SELECT * FROM ${t("fluentform_forms")}`);
```

The prefix is fetched once via `wp db prefix` and cached for the session.

## Error Handling

- `ok(text)` — Return success response
- `err(text)` — Return error response with `isError: true`
- `safeSection(label, fn)` — Wraps a query in try/catch, labels failures
- Global `uncaughtException` / `unhandledRejection` handlers prevent server crash
- WP-CLI PHP deprecation warnings are stripped via `stripNoise()`

## Database Table Map

| Plugin | Prefix | Tables |
|--------|--------|--------|
| FluentForm | `fluentform_` | forms, form_meta, form_analytics, submissions, submission_meta, entry_details, logs, order_items, subscriptions, transactions |
| FluentForm | `ff_` | scheduled_actions |
| Fluent Community | `fcom_` | spaces, space_user, posts, post_reactions, post_comments, terms, term_feed, notifications, notification_users, user_activities, xprofile, media_archive, meta |
| Fluent Cart | `fct_` | orders, order_addresses, order_items, order_meta, order_tax_rate, order_operations, order_download_permissions, order_transactions, product_details, product_meta, product_variations, product_downloads, customers, customer_addresses, customer_meta, coupons, applied_coupons, atts_groups, atts_relations, atts_terms, shipping_classes, shipping_methods, shipping_zones, tax_classes, tax_rates, carts, labels, label_relationships, meta, activity, subscriptions, subscription_meta, scheduled_actions, webhook_logger, retention_snapshots |
| Fluent Player | `flp_` | email_collections, visits |
| FluentCRM | `fc_` | subscribers, subscriber_meta, subscriber_pivot, subscriber_notes, campaigns, campaign_emails, campaign_url_metrics, lists, tags, terms, term_relations, meta, url_stores, funnels, funnel_sequences, funnel_subscribers, funnel_metrics, event_tracking, activity_logs, companies |
| Fluent SMTP | `fsmpt_` | email_logs |
