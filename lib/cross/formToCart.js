import { dbQuery, t, z, ok, err, escSql, safeInt, safeSection } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_form_to_cart",
    "Trace FluentForm payment submission to Fluent Cart order. Debug cross-plugin payment flow.",
    {
      submission_id: z.coerce.number().optional(),
      email: z.string().optional().describe("Customer email to trace"),
      limit: z.coerce.number().optional().default(10),
    },
    async ({ submission_id, email, limit }) => {
      const lim = safeInt(limit) || 10;
      const sid = submission_id ? safeInt(submission_id) : null;

      const sections = [];

      if (sid) {
        sections.push(safeSection("FluentForm Submission", () =>
          dbQuery(`SELECT id, form_id, status, payment_status, payment_total, created_at FROM ${t("fluentform_submissions")} WHERE id = ${sid}`)
        ));
        sections.push(safeSection("FluentForm Transactions", () =>
          dbQuery(`SELECT * FROM ${t("fluentform_transactions")} WHERE submission_id = ${sid}`)
        ));
        // Try to find matching cart order by email/time
        const subData = dbQuery(`SELECT response, created_at FROM ${t("fluentform_submissions")} WHERE id = ${sid}`);
        const emailMatch = subData.match(/[\w.+-]+@[\w.-]+/);
        if (emailMatch) {
          const e = escSql(emailMatch[0]);
          sections.push(safeSection(`Cart Orders for ${emailMatch[0]}`, () =>
            dbQuery(
              `SELECT o.id, o.status, o.total, o.payment_method, o.created_at
               FROM ${t("fct_orders")} o
               JOIN ${t("fct_customers")} c ON c.id = o.customer_id
               WHERE c.email = '${e}' ORDER BY o.id DESC LIMIT ${lim}`
            )
          ));
        }
      } else if (email) {
        const e = escSql(email);
        sections.push(safeSection("FluentForm Submissions", () =>
          dbQuery(`SELECT id, form_id, status, payment_status, created_at FROM ${t("fluentform_submissions")} WHERE response LIKE '%${e}%' ORDER BY id DESC LIMIT ${lim}`)
        ));
        sections.push(safeSection("FluentForm Transactions", () =>
          dbQuery(`SELECT * FROM ${t("fluentform_transactions")} WHERE payer_email = '${e}' ORDER BY id DESC LIMIT ${lim}`)
        ));
        sections.push(safeSection("Cart Customer", () =>
          dbQuery(`SELECT * FROM ${t("fct_customers")} WHERE email = '${e}'`)
        ));
        sections.push(safeSection("Cart Orders", () =>
          dbQuery(
            `SELECT o.id, o.status, o.total, o.payment_method, o.created_at
             FROM ${t("fct_orders")} o
             JOIN ${t("fct_customers")} c ON c.id = o.customer_id
             WHERE c.email = '${e}' ORDER BY o.id DESC LIMIT ${lim}`
          )
        ));
      } else {
        return err("Provide submission_id or email to trace.");
      }

      return ok(sections.join("\n\n"));
    }
  );
}
