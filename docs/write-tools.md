# Write Tools Reference

All write tools require `confirm: true`. Claude Code will also prompt you before execution.

---

## `ff_write` — FluentForm Free

### create_form
Create a blank form.
```
ff_write(action: "create_form", title: "My Test Form", confirm: true)
ff_write(action: "create_form", title: "Payment Form", fields_json: "[...]", confirm: true)
```

### create_form_with_fields
Create form from a template with pre-built fields.

| Template | Fields Included |
|----------|----------------|
| `contact` | Name, Email, Subject, Message, Submit |
| `payment` | Name, Email, Payment Item, Payment Method, Submit |
| `registration` | Username, Email, Password, Name, Submit |
| `survey` | Rating, Select dropdown, Textarea, Submit |
| `multi_step` | Step 1 (Name, Email) → Step 2 (Company, Message), Submit |

```
ff_write(action: "create_form_with_fields", template: "contact", confirm: true)
ff_write(action: "create_form_with_fields", template: "payment", title: "Donation Form", confirm: true)
ff_write(action: "create_form_with_fields", template: "multi_step", confirm: true)
```

### update_form_title
```
ff_write(action: "update_form_title", form_id: 1706, title: "Updated Title", confirm: true)
```

### update_form_fields
Replace the entire form fields JSON.
```
ff_write(action: "update_form_fields", form_id: 1706, fields_json: "[{...}]", confirm: true)
```

### duplicate_form
Clone a form with all fields. Title gets " (Copy)" suffix.
```
ff_write(action: "duplicate_form", form_id: 1706, confirm: true)
```

### create_submission
Insert a test submission. Auto-generates serial number.
```
ff_write(action: "create_submission", form_id: 1706, response_json: '{"name":"John","email":"john@test.com"}', confirm: true)
ff_write(action: "create_submission", form_id: 1706, status: "read", confirm: true)
```

### update_submission_status
```
ff_write(action: "update_submission_status", submission_id: 450, status: "read", confirm: true)
ff_write(action: "update_submission_status", submission_id: 450, status: "trashed", confirm: true)
```

### update_submission_response
Update the response JSON of an existing submission.
```
ff_write(action: "update_submission_response", submission_id: 450, response_json: '{"name":"Jane","email":"jane@test.com"}', confirm: true)
```

### delete_submission
Deletes submission + entry_details + submission_meta.
```
ff_write(action: "delete_submission", submission_id: 450, confirm: true)
```

### update_form_meta
Upsert any form meta key. Updates if exists, inserts if not.
```
ff_write(action: "update_form_meta", form_id: 1706, meta_key: "formSettings", meta_value: "{...}", confirm: true)
```

### add_form_notification
Add an email notification. Pass custom JSON or use the default admin notification.
```
ff_write(action: "add_form_notification", form_id: 1706, confirm: true)
ff_write(action: "add_form_notification", form_id: 1706, notification_json: '{"name":"Custom","sendTo":{"type":"email","email":"me@test.com"},...}', confirm: true)
```

### add_form_confirmation
Set confirmation message or redirect.
```
ff_write(action: "add_form_confirmation", form_id: 1706, confirm: true)
ff_write(action: "add_form_confirmation", form_id: 1706, confirmation_json: '{"redirectTo":"customUrl","customUrl":"https://thanks.example.com"}', confirm: true)
```

### reset_form_analytics
Clear all analytics data for a form.
```
ff_write(action: "reset_form_analytics", form_id: 1706, confirm: true)
```

### update_scheduled_action
Retry a failed scheduled action or change its status.
```
ff_write(action: "update_scheduled_action", action_id: 55, status: "pending", confirm: true)
```

---

## `ff_pro_write` — FluentForm Pro

### create_transaction
Insert a test payment record. Syncs submission payment_status automatically.
```
ff_pro_write(action: "create_transaction", submission_id: 450, payment_method: "stripe", amount: 29.99, status: "paid", confirm: true)
ff_pro_write(action: "create_transaction", submission_id: 450, payment_method: "paypal", amount: 50, charge_id: "PAY-123", confirm: true)
```

### update_transaction_status
Change transaction status. Also syncs the parent submission.
```
ff_pro_write(action: "update_transaction_status", transaction_id: 12, status: "refunded", confirm: true)
ff_pro_write(action: "update_transaction_status", transaction_id: 12, status: "failed", confirm: true)
```

### create_subscription
Insert a test recurring subscription.
```
ff_pro_write(action: "create_subscription", submission_id: 450, payment_method: "stripe", recurring_amount: 9.99, billing_interval: "monthly", confirm: true)
```

### update_subscription_status
```
ff_pro_write(action: "update_subscription_status", subscription_id: 5, status: "cancelled", confirm: true)
ff_pro_write(action: "update_subscription_status", subscription_id: 5, status: "expired", confirm: true)
```

### add_integration_feed
Add a webhook, CRM, or other integration config to a form.
```
ff_pro_write(action: "add_integration_feed", form_id: 1706, integration_name: "webhook", confirm: true)
ff_pro_write(action: "add_integration_feed", form_id: 1706, integration_name: "hubspot", integration_json: '{"name":"HubSpot Feed","enabled":true,...}', confirm: true)
```

---

## `fp_write` — Fluent Player

### create_media
Create a player media post with source URL.
```
fp_write(action: "create_media", title: "Demo Video", source_url: "https://example.com/video.mp4", source_type: "html5", media_type: "video", confirm: true)
fp_write(action: "create_media", title: "YouTube Demo", source_url: "https://youtube.com/watch?v=abc", source_type: "youtube", confirm: true)
```

### update_media_source
Change the video source without recreating.
```
fp_write(action: "update_media_source", media_id: 100, source_url: "https://new-url.com/video.mp4", source_type: "html5", confirm: true)
```

### update_meta / delete_meta
Manage any player post meta.
```
fp_write(action: "update_meta", media_id: 100, meta_key: "_flp_autoplay", meta_value: "1", confirm: true)
fp_write(action: "delete_meta", media_id: 100, meta_key: "_flp_autoplay", confirm: true)
```

### create_preset
Create a player preset with styling/behavior config.
```
fp_write(action: "create_preset", title: "Minimal Player", confirm: true)
fp_write(action: "create_preset", title: "Full Controls", preset_json: '{"controls":true,"autoplay":false}', confirm: true)
```

### add_layer
Add an overlay layer (email collection, CTA, etc.) to a video.
```
fp_write(action: "add_layer", media_id: 100, confirm: true)
fp_write(action: "add_layer", media_id: 100, layer_json: '{"type":"cta","trigger":"time","trigger_value":30,"settings":{"text":"Buy Now","url":"https://shop.com"}}', confirm: true)
```

### create_email_collection
Insert a test email capture record.
```
fp_write(action: "create_email_collection", media_id: 100, email: "viewer@test.com", name: "Test Viewer", confirm: true)
```

### clear_visits
Reset analytics visits for a video.
```
fp_write(action: "clear_visits", media_id: 100, confirm: true)
```

---

## `fcart_write` — Fluent Cart

### update_order_status
```
fcart_write(action: "update_order_status", order_id: 25, status: "completed", confirm: true)
```

### add_order_note
```
fcart_write(action: "add_order_note", order_id: 25, note: "Customer confirmed delivery", confirm: true)
```

### update_product_stock
```
fcart_write(action: "update_product_stock", product_id: 3, stock_status: "out-of-stock", confirm: true)
```

### update_customer_status
```
fcart_write(action: "update_customer_status", customer_id: 10, status: "active", confirm: true)
```

---

## `fcom_write` — Fluent Community

### update_post_status
```
fcom_write(action: "update_post_status", post_id: 50, status: "published", confirm: true)
fcom_write(action: "update_post_status", post_id: 50, status: "draft", confirm: true)
```

### delete_post
Deletes post + reactions + comments.
```
fcom_write(action: "delete_post", post_id: 50, confirm: true)
```

### add_user_to_space
Uses ON DUPLICATE KEY — safe to call multiple times.
```
fcom_write(action: "add_user_to_space", space_id: 1, user_id: 5, role: "member", confirm: true)
fcom_write(action: "add_user_to_space", space_id: 1, user_id: 5, role: "moderator", confirm: true)
```

### remove_user_from_space
Sets status to "left" (soft delete).
```
fcom_write(action: "remove_user_from_space", space_id: 1, user_id: 5, confirm: true)
```

### update_space_status
```
fcom_write(action: "update_space_status", space_id: 1, status: "active", confirm: true)
```
