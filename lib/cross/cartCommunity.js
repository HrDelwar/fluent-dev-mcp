import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_cart_community_sync",
    "Check Cart ↔ Community sync: products granting space/course access, enrollment mismatches.",
    {
      action: z.enum(["paywalls", "sync_check", "product_spaces"]),
      product_id: z.coerce.number().optional(),
      space_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, product_id, space_id, limit }) => {
      const lim = safeInt(limit) || 25;
      const pid = product_id ? safeInt(product_id) : null;
      const sid = space_id ? safeInt(space_id) : null;

      switch (action) {
        case "paywalls":
          return ok(dbQuery(
            `SELECT pm.product_id, p.post_title as product, pm.meta_value as integration_data
             FROM ${t("fct_product_meta")} pm
             JOIN ${t("fct_product_details")} pd ON pd.id = pm.product_id
             JOIN ${t("posts")} p ON pd.post_id = p.ID
             WHERE pm.meta_key = 'fluent_community' LIMIT ${lim}`
          ));
        case "sync_check": {
          if (!sid) return err("space_id required");
          const inSpace = dbQuery(`SELECT user_id FROM ${t("fcom_space_user")} WHERE space_id = ${sid} AND status = 'active'`);
          const purchased = dbQuery(
            `SELECT DISTINCT c.user_id
             FROM ${t("fct_orders")} o
             JOIN ${t("fct_customers")} c ON c.id = o.customer_id
             JOIN ${t("fct_order_items")} oi ON oi.order_id = o.id
             JOIN ${t("fct_product_meta")} pm ON pm.product_id = oi.product_id AND pm.meta_key = 'fluent_community'
             WHERE o.status = 'completed'`
          );
          return ok(`=== ENROLLED IN SPACE ${sid} ===\n${inSpace}\n\n=== PURCHASED ACCESS ===\n${purchased}\n\nCompare these lists to find sync mismatches.`);
        }
        case "product_spaces":
          if (!pid) return err("product_id required");
          return ok(dbQuery(`SELECT meta_key, meta_value FROM ${t("fct_product_meta")} WHERE product_id = ${pid} AND meta_key = 'fluent_community'`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
