# Architecture

## Runtime Flow

```
Claude Code <-> MCP stdio <-> fluent-dev-mcp <-> WP-CLI / WordPress / MySQL
```

1. Claude Code sends an MCP tool call over stdio.
2. `server.js` creates the MCP server and registers module groups.
3. A module handler validates input with `zod`.
4. The handler calls helpers from `lib/wp.js` or `lib/shared.js`.
5. WordPress data is read or changed through WP-CLI, SQL, or PHP evaluation.
6. Tool output is returned as text via `ok()` or `err()`.

## Module Layout

```
server.js                  Entry point and module registration
lib/wp.js                  Config loading, active site state, WP-CLI, SQL, escaping
lib/shared.js              Shared write helpers
lib/core/                  WordPress core, logs, cron, DB, PHP eval
lib/fluentform/            FluentForm read tools
lib/fluentform/write/      FluentForm write tools
lib/community/             Fluent Community read tools
lib/community/write/       Fluent Community write tools
lib/player/                Fluent Player read tools
lib/player/write/          Fluent Player write tools
lib/cart/                  Fluent Cart read tools
lib/cart/write/            Fluent Cart write tools
lib/crm/                   FluentCRM tools
lib/smtp/                  Fluent SMTP tools
lib/cross/                 Cross-plugin reporting and tracing
lib/acf/                   ACF and FluentForm ACF mapping tools
lib/acf/write/             ACF post/user write tools
lib/dev/                   Audits, REST API, tables, hooks, pre-review
scripts/                   Smoke tests and local utilities
docs/                      Team setup, reference, examples
```

## Tool Registration

The server currently registers 74 tools:

| Area | Count | Examples |
|------|-------|----------|
| Core | 10 | `wp_cli`, `wp_db_query`, `wp_eval`, `wp_eval_unsafe` |
| FluentForm | 15 | `ff_forms`, `ff_security`, `ff_form_write`, `ff_payment_write` |
| Community | 9 | `fcom_spaces`, `fcom_post_create`, `fcom_member_write` |
| Player | 4 | `fp_media`, `fp_analytics`, `fp_media_write` |
| Cart | 8 | `fcart_orders`, `fcart_subscriptions`, `fcart_order_write` |
| CRM | 3 | `fcrm_contacts`, `fcrm_campaigns`, `fcrm_automations` |
| SMTP | 1 | `fsmtp_emails` |
| Cross-plugin | 7 | `fluent_user_360`, `fluent_revenue_report`, `fcom_media` |
| ACF | 6 | `acf_fields`, `acf_values`, `acf_post_write` |
| Developer | 11 | `fluent_rest_api`, `fluent_pre_review`, `ff_pre_review` |

New tools are added by creating a module function that calls `server.tool(...)`, exporting `register(server)`, and wiring that register function into the relevant `index.js` and `server.js`.

## Configuration

`lib/wp.js` resolves configuration in this order:

```
CLI args -> environment variables -> .env -> config.json -> defaults
```

Use `.env` for a single local site. Use `config.json` for multiple sites and switch mid-session with:

```
wp_switch_site(site: "testing")
```

Site-specific values include `wpPath`, `pluginsPath`, `wpCliPath`, `phpPath`, and a cached table prefix.

## Data Access

- `wpCli(command)` runs WP-CLI against the active site.
- `dbQuery(sql)` executes SQL through `wp db query`.
- `dbQuerySafe(sql)` allows only read-only `SELECT`, `SHOW`, `DESCRIBE`, and `EXPLAIN` queries without semicolons.
- `t("table_name")` prepends the active WordPress table prefix. Never hardcode `wp_`.
- `wp_eval` runs read-only PHP expressions with a dangerous-function blocklist.
- `wp_eval_unsafe` runs unrestricted PHP and requires `confirm: true`.

## Security Model

Inputs should use the existing helpers:

- `escSql()` for SQL values.
- `escShellArg()` for shell arguments.
- `safeInt()`, `safeIdentifier()`, and `safeDate()` for normalization.
- `requireConfirm()` for write-capable tools.

`wp_cli` blocks destructive commands such as `eval`, `db drop`, plugin/theme mutation, user mutation, post mutation, and `search-replace`. Internal tools may still call WP-CLI eval for controlled behavior.

Write-capable tools require `confirm: true` or an explicit write flag such as `allow_write: true` for `fluent_rest_api`. Treat `wp_eval_unsafe` as full WordPress/PHP access and limit it to trusted local or staging sites.

## Error Handling

- `ok(text)` returns a successful MCP response.
- `err(text)` returns an MCP error response.
- `safeSection(label, fn)` isolates failures inside multi-section reports.
- Global `uncaughtException` and `unhandledRejection` handlers prevent the MCP server from crashing on individual tool failures.
- WP-CLI PHP deprecation, warning, and notice noise is stripped before returning output.

## Table Prefixes

| Plugin | Prefix | Common Tables |
|--------|--------|---------------|
| WordPress | active site prefix | `posts`, `postmeta`, `users`, `usermeta`, `options` |
| FluentForm | `fluentform_` | `forms`, `form_meta`, `submissions`, `transactions`, `subscriptions`, `logs` |
| Fluent Community | `fcom_` | `spaces`, `space_user`, `posts`, `notifications`, `media_archive` |
| Fluent Cart | `fct_` | `orders`, `order_items`, `customers`, `products`, `subscriptions`, `carts` |
| Fluent Player | `flp_` | `visits`, `email_collections` |
| FluentCRM | `fc_` | `subscribers`, `campaigns`, `funnels`, `lists`, `tags` |
| Fluent SMTP | `fsmpt_` | `email_logs` |
