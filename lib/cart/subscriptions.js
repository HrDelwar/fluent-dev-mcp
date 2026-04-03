import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcart_subscriptions",
    "Query Fluent Cart subscriptions: active, expiring, failed renewals.",
    {
      action: z.enum(["list", "detail", "expiring_soon", "failed", "by_customer"]),
      subscription_id: z.coerce.number().optional(),
      customer_id: z.coerce.number().optional(),
      status: z.string().optional().describe("Filter: active, cancelled, expired, pending"),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, subscription_id, customer_id, status, limit }) => {
      const lim = safeInt(limit) || 20;
      const subid = subscription_id ? safeInt(subscription_id) : null;
      const cid = customer_id ? safeInt(customer_id) : null;

      switch (action) {
        case "list": {
          let where = "1=1";
          if (status) where += ` AND status = '${escSql(status)}'`;
          return ok(dbQuery(`SELECT id, order_id, customer_id, product_id, status, recurring_amount, billing_interval, next_billing_at, created_at FROM ${t("fct_subscriptions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "detail": {
          if (!subid) return err("subscription_id required");
          const sub = dbQuery(`SELECT * FROM ${t("fct_subscriptions")} WHERE id = ${subid}`);
          const meta = dbQuery(`SELECT * FROM ${t("fct_subscription_meta")} WHERE subscription_id = ${subid}`);
          return ok(`=== SUBSCRIPTION ===\n${sub}\n\n=== META ===\n${meta}`);
        }
        case "expiring_soon":
          return ok(dbQuery(`SELECT id, order_id, customer_id, product_id, status, next_billing_at FROM ${t("fct_subscriptions")} WHERE status = 'active' AND next_billing_at <= DATE_ADD(NOW(), INTERVAL 7 DAY) ORDER BY next_billing_at ASC LIMIT ${lim}`));
        case "failed":
          return ok(dbQuery(`SELECT id, order_id, customer_id, product_id, status, recurring_amount, next_billing_at, created_at FROM ${t("fct_subscriptions")} WHERE status IN ('failed', 'past_due') ORDER BY id DESC LIMIT ${lim}`));
        case "by_customer":
          if (!cid) return err("customer_id required");
          return ok(dbQuery(`SELECT id, order_id, product_id, status, recurring_amount, billing_interval, next_billing_at FROM ${t("fct_subscriptions")} WHERE customer_id = ${cid} ORDER BY id DESC`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
