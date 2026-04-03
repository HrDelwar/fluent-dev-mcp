# Tools Reference

Complete inventory of the 74 MCP tools registered by `server.js`.

Use [write-tools.md](./write-tools.md) for write-focused examples and [setup.md](./setup.md) for installation.

---

## Core Tools (10)

| Tool | Purpose |
|------|---------|
| `wp_cli` | Run allowed WP-CLI commands against the active site. Destructive commands are blocked. |
| `wp_db_query` | Run read-only SQL: `SELECT`, `SHOW`, `DESCRIBE`, or `EXPLAIN`. |
| `wp_error_log` | Read `debug.log` with optional line count and filter. |
| `wp_error_log_write` | Write a marker message to `debug.log`; requires `confirm: true`. |
| `wp_cron` | List or run WordPress cron events. |
| `wp_site_info` | Show active site, available configured sites, WordPress version, and plugin info. |
| `wp_switch_site` | Switch the active site when using multi-site `config.json`. |
| `wp_plugin_info` | Inspect plugin status, files, hooks, and routes. |
| `wp_eval` | Run read-only PHP expressions in WordPress context. |
| `wp_eval_unsafe` | Run unrestricted PHP in WordPress context; requires `confirm: true`. |

Examples:

```
wp_cli(command: "plugin list --format=json")
wp_db_query(sql: "SELECT COUNT(*) FROM {prefix}posts")
wp_eval(code: "get_option(\"siteurl\")")
wp_eval_unsafe(code: "update_option(\"mcp_test\", \"yes\"); echo get_option(\"mcp_test\");", confirm: true)
```

---

## FluentForm Tools (15)

### Read And Diagnostic

| Tool | Main Actions |
|------|--------------|
| `ff_forms` | `list`, `fields`, `settings`, `notifications`, `stats` |
| `ff_submissions` | `list`, `detail`, `search`, `count_by_status` |
| `ff_payments` | `transactions`, `subscriptions`, `order_items`, `failed`, `by_submission` |
| `ff_integrations` | `list`, `feeds`, `global_settings` |
| `ff_analytics` | `form_views`, `submissions_over_time`, `conversion_rates`, `top_forms` |
| `ff_logs` | `recent`, `errors`, `by_form`, `scheduled_actions` |
| `ff_permissions` | Permission and role inspection for FluentForm access. |
| `ff_security` | Live security verification for BOLA/IDOR, permission gaps, and data exposure. |

### Write-Capable

| Tool | Main Actions |
|------|--------------|
| `ff_form_write` | `create`, `create_with_fields`, `create_post_form`, `update_title`, `update_fields`, `duplicate`, `delete` |
| `ff_submission_write` | `create`, `update_status`, `update_response`, `delete`, `bulk_create`, `bulk_delete` |
| `ff_notification_write` | `add`, `update`, `delete`, `test_trigger` |
| `ff_post_feed_write` | `add`, `update`, `delete`, `add_acf_mapping`, `remove_acf_mapping` |
| `ff_payment_write` | `create_transaction`, `update_transaction`, `create_subscription`, `update_subscription`, `simulate_webhook` |
| `ff_integration_write` | `add_feed`, `delete_feed` |
| `ff_meta_write` | `update`, `delete`, `add_confirmation`, `reset_analytics`, `update_scheduled_action` |

Examples:

```
ff_forms(action: "list", limit: 10)
ff_submissions(action: "detail", submission_id: 450)
ff_form_write(action: "create_with_fields", template: "contact", title: "Team Test Form", confirm: true)
```

---

## Fluent Community Tools (9)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `fcom_spaces` | `list`, `detail`, `members`, `courses` |
| `fcom_feeds` | `list`, `detail`, `engagement`, `by_user`, `moderation` |
| `fcom_members` | `list`, `profile`, `activity`, `spaces` |
| `fcom_courses` | `list`, `enrollments`, `progress`, `completion_stats` |
| `fcom_notifications` | `recent`, `by_user`, `unread_counts` |
| `fcom_post_create` | Create a feed post with optional media embed. |
| `fcom_post_write` | `update_status`, `delete` |
| `fcom_space_write` | `update_status` |
| `fcom_member_write` | `add_to_space`, `remove_from_space` |

Examples:

```
fcom_spaces(action: "list")
fcom_feeds(action: "moderation", limit: 20)
fcom_member_write(action: "add_to_space", space_id: 1, user_id: 5, role: "member", confirm: true)
```

---

## Fluent Player Tools (4)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `fp_media` | `list`, `detail`, `presets`, `by_type` |
| `fp_analytics` | `views`, `email_collections`, `top_videos`, `by_video` |
| `fp_media_write` | `create`, `update_source`, `update_meta`, `delete_meta`, `create_preset`, `add_layer`, `create_email_collection` |
| `fp_analytics_write` | `clear_visits` |

Examples:

```
fp_media(action: "list", limit: 10)
fp_analytics(action: "by_video", media_id: 100)
fp_media_write(action: "update_source", media_id: 100, source_url: "https://example.com/video.mp4", source_type: "html5", confirm: true)
```

---

## Fluent Cart Tools (8)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `fcart_orders` | `list`, `detail`, `by_customer`, `refunds`, `recent_failed` |
| `fcart_products` | `list`, `detail`, `variations`, `downloads`, `top_selling` |
| `fcart_customers` | `list`, `detail`, `top_by_value`, `search` |
| `fcart_subscriptions` | `list`, `detail`, `expiring_soon`, `failed`, `by_customer` |
| `fcart_analytics` | `revenue`, `revenue_by_day`, `coupon_usage`, `abandoned_carts` |
| `fcart_order_write` | `update_status`, `add_note` |
| `fcart_product_write` | `update_stock` |
| `fcart_customer_write` | `update_status` |

Examples:

```
fcart_orders(action: "detail", order_id: 847)
fcart_analytics(action: "revenue", days: 30)
fcart_order_write(action: "add_note", order_id: 25, note: "Checked by MCP", confirm: true)
```

---

## FluentCRM Tools (3)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `fcrm_contacts` | `list`, `detail`, `search`, `by_tag`, `by_list`, `notes`, `tags`, `lists` |
| `fcrm_campaigns` | `list`, `detail`, `emails`, `failed_emails`, `stats` |
| `fcrm_automations` | `list`, `detail`, `subscribers`, `metrics` |

---

## Fluent SMTP Tools (1)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `fsmtp_emails` | `recent`, `failed`, `by_to`, `by_subject`, `stats` |

---

## Cross-Plugin Tools (7)

| Tool | Purpose |
|------|---------|
| `fluent_user_360` | Unified user view across WordPress, FluentForm, Community, Cart, Player, and CRM data. |
| `fluent_integrations_status` | Detect active Fluent plugins and versions. |
| `fluent_cart_community_sync` | Inspect Cart to Community paywall and enrollment sync. |
| `fluent_revenue_report` | Combine FluentForm payment and Fluent Cart revenue. |
| `fluent_license_status` | Check pro plugin license status. |
| `fluent_form_to_cart` | Trace form submissions to cart orders by submission ID or email. |
| `fcom_media` | Inspect Community media by user, type, recency, and storage stats. |

Examples:

```
fluent_user_360(user_id: 1)
fluent_revenue_report(days: 30)
fluent_form_to_cart(email: "customer@example.com")
```

---

## ACF Tools (6)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `acf_fields` | Discover ACF fields and field groups. |
| `acf_values` | Read ACF values for posts or users. |
| `ff_acf_mappings` | Inspect FluentForm post feed ACF mappings. |
| `ff_smartcodes` | Inspect FluentForm smartcodes for mapping fields. |
| `acf_post_write` | `update_field`, `delete_field`, `bulk_update` |
| `acf_user_write` | `update_field`, `delete_field` |

Examples:

```
acf_fields(action: "fields_by_post_type", post_type: "post")
acf_values(action: "post_values", post_id: 123)
acf_post_write(action: "update_field", post_id: 123, field_name: "company_name", field_value: "WPFluent", confirm: true)
```

---

## Developer Tools (11)

| Tool | Purpose / Main Actions |
|------|------------------------|
| `fluent_hooks` | Search and list hooks across Fluent plugins. |
| `fluent_tables` | Inspect Fluent database tables, row counts, structure, and orphan records. |
| `fluent_audit` | Scan plugin source for security and code-quality patterns. |
| `fluent_config` | Read plugin configuration from `wp_options` with secrets redacted. |
| `fluent_rest_api` | Call Fluent REST endpoints internally. Non-GET methods require `allow_write: true`. |
| `fluent_pre_review` | Run manual pre-review checks for any plugin directory. |
| `fp_pre_review` | Fluent Player pre-review wrapper for free/pro/both variants. |
| `ff_pre_review` | FluentForm pre-review wrapper for free/pro/both variants. |
| `fluent_pre_review_baseline` | Manage baseline fingerprints for pre-review findings. |
| `fp_pre_review_baseline` | Fluent Player baseline wrapper. |
| `ff_pre_review_baseline` | FluentForm baseline wrapper. |

Examples:

```
fluent_hooks(action: "search", query: "submission")
fluent_rest_api(action: "call", method: "GET", endpoint: "/fluent-forms/v1/forms")
ff_pre_review(variant: "both", base: "dev", include_uncommitted: true)
```

---

## Safety Notes

- Read-only SQL is enforced by `wp_db_query`.
- `wp_cli` blocks destructive commands; use specific write tools for changes.
- Write-capable tools require `confirm: true` or `allow_write: true`.
- `wp_eval_unsafe` is full-power PHP execution. Use only on trusted local or staging sites.
