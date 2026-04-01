# Tools Reference

Complete reference for all 53 tools and 65+ actions.

---

## Core Tools

### `wp_cli`
Run any WP-CLI command against the active WordPress site.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `command` | string | yes | WP-CLI command without "wp" prefix |

**Blocked commands:** `eval`, `eval-file`, `db drop`, `db reset`, `db export`, `db import`, `db create`, `site empty`, `site delete`, `plugin install/delete/activate/deactivate`, `theme install/delete`, `core update/download`, `user delete/create`, `option update/delete/add`, `post delete/update/create`, `search-replace`

**Examples:**
```
wp_cli(command: "plugin list --format=json")
wp_cli(command: "option get siteurl")
wp_cli(command: "cache flush")
wp_cli(command: "user list --role=administrator --format=table")
```

---

### `wp_db_query`
Run read-only SQL queries. No semicolons allowed (prevents stacked queries).

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `sql` | string | yes | SELECT, SHOW, DESCRIBE, or EXPLAIN query |

**Examples:**
```
wp_db_query(sql: "SELECT COUNT(*) FROM wp_posts WHERE post_type = 'page'")
wp_db_query(sql: "SHOW TABLES LIKE '%fluent%'")
wp_db_query(sql: "DESCRIBE wp_fluentform_forms")
```

---

### `wp_error_log`
Read WordPress debug.log with optional filtering.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `lines` | number | 50 | Lines from end of file |
| `filter` | string | — | Grep filter (case-insensitive) |

**Examples:**
```
wp_error_log(lines: 100, filter: "Fatal")
wp_error_log(filter: "fluentform")
wp_error_log(lines: 200, filter: "payment")
```

---

### `wp_cron`
List or run WordPress cron events.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list` or `run` |
| `hook` | string | for run | Hook name to execute |

---

### `wp_site_info`
Show active site details, available sites for switching, URL, WP version, active plugins. No parameters.

---

### `wp_switch_site`
Switch the active WordPress site mid-session. Requires `config.json` with multiple sites.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `site` | string | yes | Site name from config.json |

**Examples:**
```
wp_switch_site(site: "testing")
wp_switch_site(site: "staging")
wp_switch_site(site: "fresh")
```

After switching, all tools (queries, WP-CLI, error logs) operate on the new site. Table prefix is re-detected automatically.

---

### `wp_plugin_info`
Get plugin details.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `plugin` | string | yes | Plugin directory name |
| `action` | enum | yes | `status`, `files`, `hooks`, `routes` |

---

## FluentForm Tools

### `ff_forms`
Query forms with submission counts, fields, settings, notifications.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `fields`, `settings`, `notifications`, `stats` |
| `form_id` | number | for fields/settings/notifications | Form ID |
| `limit` | number | no | Default 25 |

**Examples:**
```
ff_forms(action: "list")
ff_forms(action: "fields", form_id: 1706)
ff_forms(action: "stats")
ff_forms(action: "notifications", form_id: 1706)
```

---

### `ff_submissions`
Query submissions with search, date filtering, status counts.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `search`, `count_by_status` |
| `form_id` | number | for list/count_by_status | Form ID |
| `submission_id` | number | for detail | Submission ID |
| `status` | string | no | `unread`, `read`, `trashed`, `favourites` |
| `search` | string | for search action | Text to find in response JSON |
| `date_from` | string | no | YYYY-MM-DD |
| `date_to` | string | no | YYYY-MM-DD |
| `limit` | number | no | Default 20 |

**Examples:**
```
ff_submissions(action: "list", form_id: 1706)
ff_submissions(action: "detail", submission_id: 450)
ff_submissions(action: "search", search: "john@example.com")
ff_submissions(action: "count_by_status", form_id: 1706)
ff_submissions(action: "list", form_id: 1706, status: "unread", date_from: "2026-03-01")
```

---

### `ff_payments`
Query payment transactions, subscriptions, order items.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `transactions`, `subscriptions`, `order_items`, `failed`, `by_submission` |
| `form_id` | number | no | Filter by form |
| `submission_id` | number | for by_submission | Submission ID |
| `limit` | number | no | Default 20 |

**Examples:**
```
ff_payments(action: "transactions", form_id: 1694)
ff_payments(action: "failed")
ff_payments(action: "by_submission", submission_id: 450)
```

---

### `ff_integrations`
Inspect per-form integration feeds and global settings.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `feeds`, `global_settings` |
| `form_id` | number | for list/feeds | Form ID |

---

### `ff_analytics`
Form views, submission trends, conversion rates.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `form_views`, `submissions_over_time`, `conversion_rates`, `top_forms` |
| `form_id` | number | for form_views | Form ID |
| `days` | number | no | Lookback period, default 30 |
| `limit` | number | no | Default 10 |

---

### `ff_logs`
Application logs, errors, scheduled actions.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `recent`, `errors`, `by_form`, `scheduled_actions` |
| `form_id` | number | for by_form/scheduled_actions | Form ID |
| `component` | string | no | Filter: `notification`, `payment`, etc. |
| `limit` | number | no | Default 30 |

---

## Fluent Community Tools

### `fcom_spaces`
Query spaces with member counts, details, course listing.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `members`, `courses` |
| `space_id` | number | for detail/members | Space ID |
| `limit` | number | no | Default 25 |

---

### `fcom_feeds`
Query posts/feeds, engagement stats, moderation queue.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `engagement`, `by_user`, `moderation` |
| `space_id` | number | no | Filter by space |
| `post_id` | number | for detail/engagement | Post ID |
| `user_id` | number | for by_user | User ID |
| `limit` | number | no | Default 20 |

---

### `fcom_members`
Query members with profiles, activity, space memberships.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `profile`, `activity`, `spaces` |
| `user_id` | number | for profile/activity/spaces | User ID |
| `search` | string | no | Search by name or email |
| `limit` | number | no | Default 25 |

---

### `fcom_courses`
Course enrollment, progress, completion stats.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `enrollments`, `progress`, `completion_stats` |
| `space_id` | number | for enrollments/completion_stats | Course space ID |
| `user_id` | number | for progress | User ID |
| `limit` | number | no | Default 25 |

---

### `fcom_notifications`
Notification queue, delivery status, unread counts.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `recent`, `by_user`, `unread_counts` |
| `user_id` | number | for by_user | User ID |
| `limit` | number | no | Default 25 |

---

## Fluent Player Tools

### `fp_media`
Query videos/audio, presets, filter by type.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `presets`, `by_type` |
| `media_id` | number | for detail | Media post ID |
| `type` | string | for by_type | `video` or `audio` |
| `limit` | number | no | Default 25 |

---

### `fp_analytics`
Video views, email collections, top content.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `views`, `email_collections`, `top_videos`, `by_video` |
| `media_id` | number | for by_video | Media ID |
| `days` | number | no | Default 30 |
| `limit` | number | no | Default 20 |

---

## Fluent Cart Tools

### `fcart_orders`
Query orders, detail with items/transactions, refunds.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `by_customer`, `refunds`, `recent_failed` |
| `order_id` | number | for detail | Order ID |
| `customer_id` | number | for by_customer | Customer ID |
| `status` | string | no | `completed`, `pending`, `processing`, `refunded`, `cancelled` |
| `days` | number | no | 0 = all time |
| `limit` | number | no | Default 20 |

---

### `fcart_products`
Products with variations, pricing, top sellers.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `variations`, `downloads`, `top_selling` |
| `product_id` | number | for detail/variations/downloads | Product ID |
| `days` | number | no | For top_selling, default 30 |
| `limit` | number | no | Default 25 |

---

### `fcart_customers`
Customer list, detail, lifetime value, search.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `top_by_value`, `search` |
| `customer_id` | number | for detail | Customer ID |
| `search` | string | for search | Name or email |
| `limit` | number | no | Default 25 |

---

### `fcart_subscriptions`
Subscriptions: active, expiring, failed, by customer.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `expiring_soon`, `failed`, `by_customer` |
| `subscription_id` | number | for detail | Subscription ID |
| `customer_id` | number | for by_customer | Customer ID |
| `status` | string | no | `active`, `cancelled`, `expired`, `pending` |
| `limit` | number | no | Default 20 |

---

### `fcart_analytics`
Revenue, daily trends, coupon usage, abandoned carts.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `revenue`, `revenue_by_day`, `coupon_usage`, `abandoned_carts` |
| `days` | number | no | Default 30 |
| `limit` | number | no | Default 20 |

---

## FluentCRM Tools

### `fcrm_contacts`
Contacts with tags, lists, notes, search.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `search`, `by_tag`, `by_list`, `notes`, `tags`, `lists` |
| `contact_id` | number | for detail/notes | Contact ID |
| `tag_id` | number | for by_tag | Tag ID |
| `list_id` | number | for by_list | List ID |
| `search` | string | for search | Name or email |
| `status` | string | no | `subscribed`, `unsubscribed`, `pending`, `bounced` |
| `limit` | number | no | Default 25 |

---

### `fcrm_campaigns`
Campaigns with email stats, failed deliveries.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `emails`, `failed_emails`, `stats` |
| `campaign_id` | number | for detail/emails | Campaign ID |
| `limit` | number | no | Default 25 |

---

### `fcrm_automations`
Automation funnels, sequences, subscriber progress.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `detail`, `subscribers`, `metrics` |
| `funnel_id` | number | for detail/subscribers/metrics | Funnel ID |
| `limit` | number | no | Default 25 |

---

## Fluent SMTP Tools

### `fsmtp_emails`
Email delivery logs, failed emails, stats.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `recent`, `failed`, `by_to`, `by_subject`, `stats` |
| `to` | string | for by_to | Recipient email |
| `subject` | string | for by_subject | Subject search |
| `days` | number | no | Default 7 |
| `limit` | number | no | Default 30 |

---

## Cross-Plugin Tools

### `fluent_user_360`
Unified user view across ALL Fluent plugins. The most powerful debugging tool.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `user_id` | number | one required | WordPress user ID |
| `email` | string | one required | User email |

Returns: WP user info, form submissions, payments, community profile, spaces, posts, cart customer, orders, subscriptions, player email collections.

---

### `fluent_integrations_status`
Health check for all Fluent plugins. No parameters.

Returns: Active plugins with versions, cross-plugin constant detection.

---

### `fluent_cart_community_sync`
Check Cart ↔ Community paywall sync.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `paywalls`, `sync_check`, `product_spaces` |
| `product_id` | number | for product_spaces | Product ID |
| `space_id` | number | for sync_check | Space ID |
| `limit` | number | no | Default 25 |

---

### `fluent_revenue_report`
Combined revenue from FluentForm payments + Fluent Cart.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `days` | number | no | Default 30 |

---

### `fluent_license_status`
Check license status for all pro plugins. No parameters.

---

### `fluent_form_to_cart`
Trace a form submission through to cart order.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `submission_id` | number | one required | FluentForm submission ID |
| `email` | string | one required | Customer email |
| `limit` | number | no | Default 10 |

---

### `fcom_media`
Community media archive.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `recent`, `by_user`, `by_type`, `storage_stats` |
| `user_id` | number | for by_user | User ID |
| `media_type` | string | for by_type | `image`, `video`, `document` |
| `limit` | number | no | Default 25 |

---

## Developer Tools

### `fluent_hooks`
Search hooks across all Fluent plugins.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `search`, `by_plugin`, `list_prefixed` |
| `query` | string | for search | Hook name or keyword |
| `plugin` | string | for by_plugin | Plugin directory name |
| `prefix` | string | for list_prefixed | Hook prefix like `fluentform/` |

---

### `fluent_tables`
Database inspector.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | enum | yes | `list`, `structure`, `row_counts`, `orphans` |
| `table` | string | for structure | Table name without prefix |

---

### `fluent_audit`
Security audit scanner.

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `plugin` | string | yes | Plugin directory name |
| `check` | enum | yes | `unsanitized_input`, `nonce_check`, `capability_check`, `direct_sql`, `xss_echo`, `all` |

---

### `fluent_config`
Dump plugin configuration from wp_options (secrets redacted).

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `plugin` | enum | yes | `fluentform`, `fluent_community`, `fluent_cart`, `fluent_player`, `all` |
