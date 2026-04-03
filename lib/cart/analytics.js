import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcart_analytics",
    "Fluent Cart analytics: revenue, top products, coupons, abandoned carts.",
    {
      action: z.enum(["revenue", "revenue_by_day", "coupon_usage", "abandoned_carts"]),
      days: z.coerce.number().optional().default(30),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, days, limit }) => {
      const lim = safeInt(limit) || 20;
      const d = safeInt(days) || 30;

      switch (action) {
        case "revenue":
          return ok(dbQuery(
            `SELECT COUNT(*) as orders, SUM(total) as revenue, AVG(total) as avg_order, currency
             FROM ${t("fct_orders")} WHERE status = 'completed' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY) GROUP BY currency`
          ));
        case "revenue_by_day":
          return ok(dbQuery(
            `SELECT DATE(created_at) as date, COUNT(*) as orders, SUM(total) as revenue
             FROM ${t("fct_orders")} WHERE status = 'completed' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             GROUP BY DATE(created_at) ORDER BY date DESC`
          ));
        case "coupon_usage":
          return ok(dbQuery(
            `SELECT c.id, c.code, c.discount_type, c.amount, COUNT(ac.id) as times_used, SUM(ac.discount) as total_discounted
             FROM ${t("fct_coupons")} c
             LEFT JOIN ${t("fct_applied_coupons")} ac ON ac.coupon_id = c.id
             GROUP BY c.id ORDER BY times_used DESC LIMIT ${lim}`
          ));
        case "abandoned_carts":
          return ok(dbQuery(`SELECT id, customer_id, total, currency, created_at, updated_at FROM ${t("fct_carts")} WHERE status = 'active' ORDER BY updated_at DESC LIMIT ${lim}`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
