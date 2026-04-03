import { dbQuery, t, z, ok, safeInt, safeSection } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_revenue_report",
    "Combined revenue from FluentForm payments + Fluent Cart orders.",
    {
      days: z.coerce.number().optional().default(30),
    },
    async ({ days }) => {
      const d = safeInt(days) || 30;

      const sections = [];
      sections.push(`=== REVENUE LAST ${d} DAYS ===`);

      sections.push(safeSection("FluentForm Payments by Method", () =>
        dbQuery(
          `SELECT payment_method, COUNT(*) as count, SUM(payment_total) as total
           FROM ${t("fluentform_transactions")}
           WHERE status = 'paid' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
           GROUP BY payment_method`
        )
      ));

      sections.push(safeSection("FluentForm Total", () =>
        dbQuery(`SELECT COALESCE(SUM(payment_total), 0) as total FROM ${t("fluentform_transactions")} WHERE status = 'paid' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)`)
      ));

      sections.push(safeSection("Fluent Cart Orders by Method", () =>
        dbQuery(
          `SELECT payment_method, COUNT(*) as count, SUM(total) as total
           FROM ${t("fct_orders")}
           WHERE status = 'completed' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
           GROUP BY payment_method`
        )
      ));

      sections.push(safeSection("Fluent Cart Total", () =>
        dbQuery(`SELECT COALESCE(SUM(total), 0) as total FROM ${t("fct_orders")} WHERE status = 'completed' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)`)
      ));

      return ok(sections.join("\n\n"));
    }
  );
}
