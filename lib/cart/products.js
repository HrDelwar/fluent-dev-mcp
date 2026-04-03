import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcart_products",
    "Query Fluent Cart products: list with variations, pricing, inventory, downloads.",
    {
      action: z.enum(["list", "detail", "variations", "downloads", "top_selling"]),
      product_id: z.coerce.number().optional(),
      days: z.coerce.number().optional().default(30),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, product_id, days, limit }) => {
      const lim = safeInt(limit) || 25;
      const d = safeInt(days) || 30;
      const pid = product_id ? safeInt(product_id) : null;

      switch (action) {
        case "list":
          return ok(dbQuery(`SELECT pd.*, p.post_title as name, p.post_status FROM ${t("fct_product_details")} pd JOIN ${t("posts")} p ON pd.post_id = p.ID ORDER BY pd.id DESC LIMIT ${lim}`));
        case "detail": {
          if (!pid) return err("product_id required");
          const prod = dbQuery(`SELECT pd.*, p.post_title as name, p.post_status FROM ${t("fct_product_details")} pd JOIN ${t("posts")} p ON pd.post_id = p.ID WHERE pd.id = ${pid}`);
          const meta = dbQuery(`SELECT meta_key, meta_value FROM ${t("fct_product_meta")} WHERE product_id = ${pid}`);
          return ok(`=== PRODUCT ===\n${prod}\n\n=== META ===\n${meta}`);
        }
        case "variations":
          if (!pid) return err("product_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fct_product_variations")} WHERE product_id = ${pid}`));
        case "downloads":
          if (!pid) return err("product_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fct_product_downloads")} WHERE product_id = ${pid}`));
        case "top_selling":
          return ok(dbQuery(
            `SELECT oi.product_id, p.post_title as name, COUNT(*) as orders, SUM(oi.total) as revenue
             FROM ${t("fct_order_items")} oi
             JOIN ${t("fct_product_details")} pd ON pd.id = oi.product_id
             JOIN ${t("posts")} p ON pd.post_id = p.ID
             JOIN ${t("fct_orders")} o ON o.id = oi.order_id
             WHERE o.status = 'completed' AND o.created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             GROUP BY oi.product_id ORDER BY revenue DESC LIMIT ${lim}`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
