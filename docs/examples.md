# Developer Workflow Examples

How fluent-dev-mcp helps when you're building, testing, and fixing Fluent plugins locally with Claude Code.

---

## Bug Fixing

### "I changed the notification code and now emails don't send"

```
I just refactored EmailNotification.php and now form notifications aren't firing. 
What's broken?
```

**Claude Code with MCP:**
```
1. ff_forms(action: "list", limit: 5)              → picks a form to test with
2. ff_submission_write(action: "create", form_id: 1706,
     response_json: '{"name":"Test","email":"dev@test.com"}', confirm: true)
                                                     → creates a submission to trigger notification
3. ff_logs(action: "by_form", form_id: 1706, component: "notification")
                                                     → sees "failed" — error: "Call to undefined method formatRecipient()"
4. Reads app/Services/FormBuilder/Notifications/EmailNotification.php
                                                     → finds you renamed formatRecipient() to buildRecipient() but missed one call site on line 89
5. Fixes line 89
6. ff_submission_write(action: "create", form_id: 1706,
     response_json: '{"name":"Test2","email":"dev@test.com"}', confirm: true)
                                                     → submits again to verify
7. ff_logs(action: "by_form", form_id: 1706, component: "notification")
                                                     → status: "sent" ✅
```

**Without MCP:** Claude reads the code, spots the rename, but can't verify if the fix works. You'd have to go to the browser, submit the form manually, check the logs in admin panel, come back to Claude. With MCP it creates test data, triggers the code path, and verifies — all in one flow.

---

### "My coupon discount logic is wrong for subscription renewals"

```
I'm working on CouponApplicator.php. The discount applies on first order but 
not on renewal. Check the data and help me find the bug.
```

**Claude Code with MCP:**
```
1. fcart_subscriptions(action: "list", status: "active", limit: 5)
   → Gets real subscription records with recurring_amount values

2. wp_db_query(sql: "SELECT s.id, s.recurring_amount, o.total, ac.discount 
     FROM wp_fct_subscriptions s 
     JOIN wp_fct_orders o ON o.id = s.order_id 
     LEFT JOIN wp_fct_applied_coupons ac ON ac.order_id = o.id 
     LIMIT 5")
   → Sees: order total = $80 (discounted), but recurring_amount = $100 (full price)
   → Proves the coupon applies to order but not to subscription record

3. Reads app/Services/Checkout/CouponApplicator.php
   → Line 89: applyCouponToOrder() updates $order->total but never touches $subscription->recurring_amount

4. Fixes CouponApplicator.php

5. Verifies with test data:
   fcart_order_write(action: "update_status", order_id: 25, status: "pending", confirm: true)
   → Resets an order for re-testing
```

**Without MCP:** Claude reads the code and says "I think the issue might be that recurring_amount isn't updated." With MCP it proved it — showed the actual $80 vs $100 mismatch in the database.

---

### "I broke something in the payment webhook handler"

```
I refactored StripeWebhookHandler.php and now test payments aren't updating order status. 
Check what's happening.
```

**Claude Code with MCP:**
```
1. fcart_orders(action: "list", status: "pending", days: 1)
   → 3 pending orders from today's testing

2. fcart_orders(action: "detail", order_id: 847)
   → order status: pending, but transaction status: succeeded
   → Payment went through but order wasn't updated

3. wp_error_log(filter: "stripe", lines: 50)
   → "TypeError: Cannot read property 'metadata' of undefined at StripeWebhookHandler.php:92"

4. Reads StripeWebhookHandler.php around line 92
   → You changed $event->data->object to $event->data['object'] but Stripe SDK returns objects not arrays

5. Fixes line 92

6. fcart_order_write(action: "update_status", order_id: 847, status: "completed", confirm: true)
   → Fixes the stuck test orders
```

---

## Feature Development

### "I need to understand how form submissions are stored before I add a new field type"

```
I'm adding a file upload field to FluentForm. Show me how existing fields store 
their data in the database so I match the pattern.
```

**Claude Code with MCP:**
```
1. ff_forms(action: "fields", form_id: 1706)
   → Gets the actual form_fields JSON — sees the exact structure for input_text, textarea, select, etc.

2. ff_submissions(action: "detail", submission_id: 450)
   → Shows how a real submission stores data:
     - response column: {"name":"John","email":"john@test.com","message":"Hello"}
     - entry_details: individual field rows with field_name, field_value

3. fluent_tables(action: "structure", table: "fluentform_submissions")
   → Exact column names and types

4. fluent_tables(action: "structure", table: "fluentform_entry_details")
   → Columns: form_id, submission_id, field_name, field_value, sub_field_name

5. Reads existing field handler: app/Services/FormBuilder/Components/Text.php
   → Understands the pattern
```

Now Claude knows the exact JSON structure, database schema, and storage pattern — writes the file upload field that matches perfectly.

**Without MCP:** Claude reads the model files and migration files to guess the schema. With MCP it sees the actual data shape, which catches edge cases like nested sub_field_name values that you wouldn't know from reading code alone.

---

### "I'm building a new REST endpoint for Fluent Cart — show me the pattern"

```
I need to add a /fluent-cart/v1/analytics/retention endpoint. Show me how existing 
endpoints are structured and what data I have to work with.
```

**Claude Code with MCP:**
```
1. wp_plugin_info(plugin: "fluent-cart", action: "routes")
   → Shows all existing routes with controller mappings

2. fcart_analytics(action: "revenue_by_day", days: 30)
   → Sees actual revenue data shape

3. fluent_tables(action: "structure", table: "fct_retention_snapshots")
   → The retention table exists! Shows columns

4. wp_db_query(sql: "SELECT * FROM wp_fct_retention_snapshots LIMIT 5")
   → Sees actual retention data format

5. Reads app/Http/Controllers/AnalyticsController.php
   → Matches the pattern

6. Writes the endpoint following the exact same pattern with correct table/column names
```

---

### "I'm adding a new integration between FluentForm and Fluent Community"

```
When form 1706 is submitted, I want to auto-create a community post in space 5. 
What integration points exist and what do I need to build?
```

**Claude Code with MCP:**
```
1. fluent_integrations_status()
   → Both plugins active, constants detected

2. fluent_hooks(action: "search", query: "fluentform/submission_inserted")
   → Shows files that hook into this action

3. Reads fluent-community/Modules/Integrations/FluentForms/Bootstrap.php
   → Integration module already exists — handles user enrollment
   → But doesn't handle post creation

4. fcom_spaces(action: "detail", space_id: 5)
   → Space exists, type: "community", privacy: "public"

5. fcom_feeds(action: "list", space_id: 5, limit: 3)
   → Sees actual post structure to match

6. fluent_hooks(action: "by_plugin", plugin: "fluent-community")
   → Lists hooks for creating posts
```

Claude now knows: the integration module exists (extend it, don't build from scratch), the exact post data structure, and which hooks to use.

---

## Testing

### "I need to test my form with different field configurations"

```
Create a contact form, submit 3 test entries with different data, then show me 
what got stored.
```

**Claude Code with MCP:**
```
1. ff_form_write(action: "create_with_fields", template: "contact", title: "Test Contact v2", confirm: true)
   → Form #1712 created

2. ff_submission_write(action: "create", form_id: 1712,
     response_json: '{"names":"Alice","email":"alice@test.com","subject":"Bug","message":"Found a bug"}', confirm: true)
3. ff_submission_write(action: "create", form_id: 1712,
     response_json: '{"names":"Bob","email":"bob@test.com","subject":"Feature","message":"Need export"}', confirm: true)
4. ff_submission_write(action: "create", form_id: 1712,
     response_json: '{"names":"","email":"","subject":"","message":""}', confirm: true)
   → Empty submission to test validation edge case

5. ff_submissions(action: "list", form_id: 1712)
   → Shows all 3 stored correctly

6. ff_submissions(action: "detail", submission_id: 505)
   → Shows full detail of empty submission — did the code handle it?
```

All without opening the browser once.

---

### "Test the payment → subscription → community enrollment chain"

```
Set up a full test: payment form → Stripe transaction → subscription → 
community space enrollment. Verify each step.
```

**Claude Code with MCP:**
```
Step 1: ff_form_write(action: "create_with_fields", template: "payment", confirm: true)
        → Form #1713

Step 2: ff_submission_write(action: "create", form_id: 1713,
          response_json: '{"names":"Test Dev","email":"dev@test.com","payment_input":"99.00"}', confirm: true)
        → Submission #510

Step 3: ff_payment_write(action: "create_transaction", submission_id: 510,
          payment_method: "stripe", amount: 99.00, status: "paid", confirm: true)
        → Transaction created, submission synced to "paid" ✅

Step 4: ff_payment_write(action: "create_subscription", submission_id: 510,
          recurring_amount: 99.00, billing_interval: "monthly", confirm: true)
        → Subscription active ✅

Step 5: fcom_member_write(action: "add_to_space", space_id: 3, user_id: 1, confirm: true)
        → Enrolled in course ✅

Step 6: fluent_user_360(user_id: 1)
        → Full picture: submission ✅ payment ✅ subscription ✅ enrollment ✅
```

You just tested a 5-step cross-plugin flow in 30 seconds without touching the WordPress admin, Stripe dashboard, or browser.

---

### "I refactored the query builder — verify no data is broken"

```
I changed how FluentForm queries submissions. Run some checks to make sure 
existing data is still accessible.
```

```
1. ff_forms(action: "stats")                    → forms with submission counts still load
2. ff_submissions(action: "list", form_id: 1706, limit: 5)  → list query works
3. ff_submissions(action: "detail", submission_id: 450)      → detail with meta works
4. ff_submissions(action: "search", search: "john")          → search works
5. ff_submissions(action: "count_by_status", form_id: 1706)  → aggregation works
6. fluent_tables(action: "orphans")              → no orphaned records created
```

Quick regression check — 6 queries, 10 seconds, covers all the query patterns.

---

## Daily Development

### "Starting work on Fluent Cart — what's the current state?"

```
Give me a quick overview of the cart: products, orders, any errors.
```

```
1. fcart_products(action: "list")          → 40 products, 33 published
2. fcart_orders(action: "list", days: 7)   → recent test orders
3. fcart_analytics(action: "revenue")      → revenue summary
4. wp_error_log(filter: "fluent-cart")     → any PHP errors
```

30-second context before you start coding.

---

### "I need to understand how Fluent Player stores video config"

```
Show me a real video's metadata so I know what fields to work with.
```

```
1. fp_media(action: "list", limit: 3)
2. fp_media(action: "detail", media_id: 100)
   → All post meta: _flp_media_type, _flp_source_type, _flp_source_url, _flp_layers, etc.
```

You see the real data shape, not what the docs say it should be.

---

### "Before I push — any data issues?"

```
Quick health check before I commit.
```

```
1. fluent_tables(action: "orphans")        → orphaned records?
2. ff_logs(action: "errors")               → recent errors?
3. wp_error_log(filter: "Fatal", lines: 20) → PHP fatals?
4. fluent_integrations_status()            → all plugins still talking to each other?
```

---

### "Clean up after testing"

```
Delete the test forms and submissions I created today.
```

```
ff_submission_write(action: "delete", submission_id: 510, confirm: true)
ff_submission_write(action: "delete", submission_id: 505, confirm: true)
ff_meta_write(action: "reset_analytics", form_id: 1712, confirm: true)
```

---

## The Pattern

Every scenario follows this developer flow:

```
1. You describe what you're working on
2. Claude queries your LOCAL DATABASE to understand current state
3. Claude reads the RELEVANT CODE (1-2 files, not 8 — because data told it where to look)
4. Claude writes/fixes code using REAL column names and data shapes
5. Claude creates TEST DATA to verify the fix — no browser needed
6. Claude queries again to PROVE it works
```

Without MCP, steps 2, 5, and 6 are missing — you do them manually in the browser and admin panel. With MCP, Claude handles the entire loop.
