import { dbQuery, t, z, ok, err, safeIdentifier, safeSection } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_tables",
    "Database inspector: list all Fluent tables, check structure, row counts, find orphaned data. Call with action:'list' to discover actual tables on this site.",
    {
      action: z.enum(["list", "structure", "row_counts", "orphans"]),
      table: z.string().optional().describe("Table name without wp_ prefix (e.g. fluentform_submissions, fct_orders, fcom_spaces, fc_subscribers, flp_tracks, fsmpt_email_logs)"),
    },
    async ({ action, table }) => {
      switch (action) {
        case "list":
          return ok(
            dbQuery(`SHOW TABLES LIKE '%fluent%'`) + "\n\n" +
            dbQuery(`SHOW TABLES LIKE '%fcom%'`) + "\n\n" +
            dbQuery(`SHOW TABLES LIKE '%fct%'`) + "\n\n" +
            dbQuery(`SHOW TABLES LIKE '%flp%'`) + "\n\n" +
            dbQuery(`SHOW TABLES LIKE '%fc\\_%'`) + "\n\n" +
            dbQuery(`SHOW TABLES LIKE '%fsmpt%'`)
          );
        case "structure": {
          if (!table) return err("table name required");
          const safeTable = safeIdentifier(table);
          return ok(dbQuery(`DESCRIBE ${t(safeTable)}`));
        }
        case "row_counts": {
          const prefix = t("").replace(/_$/, "");
          return ok(dbQuery(
            `SELECT TABLE_NAME, TABLE_ROWS, ROUND(DATA_LENGTH / 1024, 1) as size_kb
             FROM INFORMATION_SCHEMA.TABLES
             WHERE TABLE_SCHEMA = DATABASE()
             AND (TABLE_NAME LIKE '${prefix}\\_fluentform%'
               OR TABLE_NAME LIKE '${prefix}\\_fcom%'
               OR TABLE_NAME LIKE '${prefix}\\_fct%'
               OR TABLE_NAME LIKE '${prefix}\\_flp%'
               OR TABLE_NAME LIKE '${prefix}\\_fc\\_%'
               OR TABLE_NAME LIKE '${prefix}\\_fsmpt%'
               OR TABLE_NAME LIKE '${prefix}\\_ff\\_%')
             ORDER BY TABLE_NAME`
          ));
        }
        case "orphans": {
          const results = [];
          results.push(safeSection("Orphaned submission_meta", () =>
            dbQuery(`SELECT COUNT(*) as orphans FROM ${t("fluentform_submission_meta")} m WHERE NOT EXISTS (SELECT 1 FROM ${t("fluentform_submissions")} s WHERE s.id = m.response_id)`)
          ));
          results.push(safeSection("Orphaned form_meta", () =>
            dbQuery(`SELECT COUNT(*) as orphans FROM ${t("fluentform_form_meta")} m WHERE NOT EXISTS (SELECT 1 FROM ${t("fluentform_forms")} f WHERE f.id = m.form_id)`)
          ));
          results.push(safeSection("Orphaned order_items (Cart)", () =>
            dbQuery(`SELECT COUNT(*) as orphans FROM ${t("fct_order_items")} oi WHERE NOT EXISTS (SELECT 1 FROM ${t("fct_orders")} o WHERE o.id = oi.order_id)`)
          ));
          results.push(safeSection("Orphaned space_user (Community)", () =>
            dbQuery(`SELECT COUNT(*) as orphans FROM ${t("fcom_space_user")} su WHERE NOT EXISTS (SELECT 1 FROM ${t("fcom_spaces")} s WHERE s.id = su.space_id)`)
          ));
          return ok(results.join("\n\n"));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
