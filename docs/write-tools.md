# Write Tools Reference

Write-capable tools can change local WordPress data. Use them only on trusted development or staging sites unless the task explicitly calls for production work. Most tools require `confirm: true`; REST write calls require `allow_write: true`.

---

## Core

### `wp_error_log_write`
Write a marker to `debug.log`.

```
wp_error_log_write(message: "checking checkout flow", confirm: true)
```

### `wp_eval_unsafe`
Run unrestricted PHP in WordPress context. This can create, update, delete, or execute any available PHP/WP function.

```
wp_eval_unsafe(code: "update_option(\"mcp_test\", \"yes\"); echo get_option(\"mcp_test\");", confirm: true)
```

---

## FluentForm

| Tool | Actions |
|------|---------|
| `ff_form_write` | `create`, `create_with_fields`, `create_post_form`, `update_title`, `update_fields`, `duplicate`, `delete` |
| `ff_submission_write` | `create`, `update_status`, `update_response`, `delete`, `bulk_create`, `bulk_delete` |
| `ff_notification_write` | `add`, `update`, `delete`, `test_trigger` |
| `ff_post_feed_write` | `add`, `update`, `delete`, `add_acf_mapping`, `remove_acf_mapping` |
| `ff_payment_write` | `create_transaction`, `update_transaction`, `create_subscription`, `update_subscription`, `simulate_webhook` |
| `ff_integration_write` | `add_feed`, `delete_feed` |
| `ff_meta_write` | `update`, `delete`, `add_confirmation`, `reset_analytics`, `update_scheduled_action` |

Examples:

```
ff_form_write(action: "create_with_fields", template: "contact", title: "Team Test Form", confirm: true)
ff_submission_write(action: "bulk_create", form_id: 1706, count: 5, confirm: true)
ff_meta_write(action: "reset_analytics", form_id: 1706, confirm: true)
```

---

## Fluent Community

| Tool | Actions |
|------|---------|
| `fcom_post_create` | Create feed posts with optional media embeds |
| `fcom_post_write` | `update_status`, `delete` |
| `fcom_space_write` | `update_status` |
| `fcom_member_write` | `add_to_space`, `remove_from_space` |

Examples:

```
fcom_post_write(action: "update_status", post_id: 50, status: "published", confirm: true)
fcom_member_write(action: "add_to_space", space_id: 1, user_id: 5, role: "member", confirm: true)
```

---

## Fluent Player

| Tool | Actions |
|------|---------|
| `fp_media_write` | `create`, `update_source`, `update_meta`, `delete_meta`, `create_preset`, `add_layer`, `create_email_collection` |
| `fp_analytics_write` | `clear_visits` |

Examples:

```
fp_media_write(action: "create", title: "Demo Video", source_url: "https://example.com/video.mp4", source_type: "html5", confirm: true)
fp_analytics_write(action: "clear_visits", media_id: 100, confirm: true)
```

---

## Fluent Cart

| Tool | Actions |
|------|---------|
| `fcart_order_write` | `update_status`, `add_note` |
| `fcart_product_write` | `update_stock` |
| `fcart_customer_write` | `update_status` |

Examples:

```
fcart_order_write(action: "add_note", order_id: 25, note: "Customer confirmed delivery", confirm: true)
fcart_product_write(action: "update_stock", product_id: 3, stock_status: "out-of-stock", confirm: true)
```

---

## ACF

| Tool | Actions |
|------|---------|
| `acf_post_write` | `update_field`, `delete_field`, `bulk_update` |
| `acf_user_write` | `update_field`, `delete_field` |

Examples:

```
acf_post_write(action: "update_field", post_id: 123, field_name: "company_name", field_value: "WPFluent", confirm: true)
acf_user_write(action: "delete_field", user_id: 5, field_name: "profile_note", confirm: true)
```

---

## REST Writes

`fluent_rest_api` is read-oriented by default. For `POST`, `PUT`, or `DELETE`, pass `allow_write: true`.

```
fluent_rest_api(method: "POST", endpoint: "/fluent-community/v2/feeds", params: {"content":"Test"}, allow_write: true)
```
