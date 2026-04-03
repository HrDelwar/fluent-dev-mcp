import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcart_product_write",
    "Write to FluentCart products: update stock status.",
    {
      action: z.enum(["update_stock"]),
      product_id: z.coerce.number().describe("Product ID"),
      stock_status: z.enum(["in-stock", "out-of-stock"]).describe("Stock status"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const productId = safeInt(input.product_id);
      if (!productId) return err("Invalid product_id");

      switch (input.action) {
        case "update_stock": {
          if (!input.stock_status) return err("stock_status is required");
          const stockStatus = safeIdentifier(input.stock_status);
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcart_products")} SET stock_status = '${escSql(stockStatus)}', updated_at = '${ts}' WHERE id = ${productId}`
          );
          const result = dbQuery(
            `SELECT id, title, stock_status, updated_at FROM ${t("fcart_products")} WHERE id = ${productId}`
          );
          return ok(`Product stock updated:\n${result}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
