import { dbQuerySafe, z, ok } from "../wp.js";

const TABLE_REFERENCE = `
IMPORTANT: Use {prefix} placeholder for table prefix (auto-replaced with actual prefix, e.g. wp_). NEVER hardcode wp_.
Example: SELECT * FROM {prefix}fluentform_forms

Tables by plugin:
FluentForm: fluentform_forms, fluentform_submissions, fluentform_submission_meta, fluentform_entry_details, fluentform_form_meta, fluentform_form_analytics, fluentform_logs, fluentform_order_items, fluentform_transactions, fluentform_subscriptions, fluentform_scheduled_actions
FluentCRM: fc_subscribers, fc_subscriber_meta, fc_subscriber_notes, fc_subscriber_pivot, fc_tags, fc_lists, fc_campaign_emails, fc_campaigns, fc_campaign_url_metrics, fc_meta, fc_url_stores, fc_funnel_subscribers, fc_funnels, fc_funnel_sequences, fc_funnel_metrics
Fluent Community: fcom_spaces, fcom_space_user, fcom_feeds, fcom_reactions, fcom_comments, fcom_media, fcom_notifications, fcom_xprofiles, fcom_space_groups, fcom_bookmarks, fcom_terms, fcom_term_feed
Fluent Cart: fct_orders, fct_order_items, fct_order_transactions, fct_products, fct_plans, fct_subscriptions, fct_customers, fct_coupons, fct_order_notes, fct_product_meta
Fluent Player: flp_tracks, flp_visits, flp_media_meta
Fluent SMTP: fsmpt_email_logs
WordPress core: posts, postmeta, users, usermeta, options, terms, term_taxonomy, term_relationships, comments, commentmeta

FluentForm form_meta keys (in fluentform_form_meta table):
- is_conversion_form: "yes" = conversational form
- notifications: JSON array of email notifications
- confirmations: JSON confirmation settings
- formSettings: JSON form settings (scheduling, restrictions, etc.)
- postFeeds: JSON array of post feed configs
- advancedValidationSetting: custom validation rules
- _fluentform_{integration}_feed: integration feed configs (webhook, mailchimp, hubspot, etc.)

FluentForm forms.type column: form, conversational
FluentForm submissions.status: unread, read, favourites, trashed
FluentForm submissions.payment_status: paid, failed, refunded, pending

Use fluent_tables tool with action:"list" to verify current tables on this site.`.trim();

export function register(server) {
  server.tool(
    "wp_db_query",
    `Run a read-only SQL query. Only SELECT, SHOW, DESCRIBE, EXPLAIN allowed. No semicolons.\n\n${TABLE_REFERENCE}`,
    {
      sql: z.string().describe("SQL query. Use {prefix} for table prefix (e.g. SELECT * FROM {prefix}fluentform_forms). NEVER hardcode wp_"),
    },
    async ({ sql }) => {
      return ok(dbQuerySafe(sql));
    }
  );
}
