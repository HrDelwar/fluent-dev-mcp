import { dbQuery, t, z, ok, err, escSql, safeInt, safeSection } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_user_360",
    "Unified view of a user across ALL Fluent plugins: forms, community, cart, player. The single most powerful debugging tool.",
    {
      user_id: z.coerce.number().optional().describe("WordPress user ID"),
      email: z.string().optional().describe("User email (alternative to user_id)"),
    },
    async ({ user_id, email }) => {
      let uid = user_id ? safeInt(user_id) : null;

      if (!uid && email) {
        const safeEmail = escSql(email);
        const row = dbQuery(`SELECT ID FROM ${t("users")} WHERE user_email = '${safeEmail}' LIMIT 1`);
        const match = row.match(/(\d+)/);
        if (match) uid = parseInt(match[1]);
      }
      if (!uid) return err("Provide user_id or email");

      const sections = [];

      sections.push(safeSection("WORDPRESS USER", () =>
        dbQuery(`SELECT ID, user_login, user_email, display_name, user_registered FROM ${t("users")} WHERE ID = ${uid}`)
      ));

      sections.push(safeSection("FLUENTFORM SUBMISSIONS", () =>
        dbQuery(`SELECT id, form_id, status, payment_status, created_at FROM ${t("fluentform_submissions")} WHERE user_id = ${uid} ORDER BY id DESC LIMIT 10`)
      ));

      sections.push(safeSection("FLUENTFORM PAYMENTS", () =>
        dbQuery(`SELECT id, form_id, payment_method, payment_total, status, created_at FROM ${t("fluentform_transactions")} WHERE user_id = ${uid} ORDER BY id DESC LIMIT 10`)
      ));

      sections.push(safeSection("FLUENT COMMUNITY PROFILE", () =>
        dbQuery(`SELECT * FROM ${t("fcom_xprofile")} WHERE user_id = ${uid}`)
      ));

      sections.push(safeSection("COMMUNITY SPACES", () =>
        dbQuery(
          `SELECT su.space_id, s.title, s.type, su.role, su.status, su.created_at
           FROM ${t("fcom_space_user")} su
           JOIN ${t("fcom_spaces")} s ON s.id = su.space_id
           WHERE su.user_id = ${uid}`
        )
      ));

      sections.push(safeSection("COMMUNITY POSTS (last 10)", () =>
        dbQuery(`SELECT id, title, type, space_id, reactions_count, comments_count, created_at FROM ${t("fcom_posts")} WHERE user_id = ${uid} ORDER BY id DESC LIMIT 10`)
      ));

      sections.push(safeSection("FLUENT CART CUSTOMER", () =>
        dbQuery(`SELECT * FROM ${t("fct_customers")} WHERE user_id = ${uid}`)
      ));

      sections.push(safeSection("CART ORDERS (last 10)", () =>
        dbQuery(
          `SELECT o.id, o.status, o.payment_method, o.total, o.currency, o.created_at
           FROM ${t("fct_orders")} o
           JOIN ${t("fct_customers")} c ON c.id = o.customer_id
           WHERE c.user_id = ${uid} ORDER BY o.id DESC LIMIT 10`
        )
      ));

      sections.push(safeSection("CART SUBSCRIPTIONS", () =>
        dbQuery(
          `SELECT s.id, s.product_id, s.status, s.recurring_amount, s.next_billing_at
           FROM ${t("fct_subscriptions")} s
           JOIN ${t("fct_customers")} c ON c.id = s.customer_id
           WHERE c.user_id = ${uid}`
        )
      ));

      sections.push(safeSection("PLAYER EMAIL COLLECTIONS", () => {
        const userRow = dbQuery(`SELECT user_email FROM ${t("users")} WHERE ID = ${uid}`);
        const emailMatch = userRow.match(/[\w.+-]+@[\w.-]+/);
        if (!emailMatch) return "No email found for user.";
        return dbQuery(`SELECT id, media_id, status, created_at FROM ${t("flp_email_collections")} WHERE email = '${escSql(emailMatch[0])}' ORDER BY id DESC LIMIT 10`);
      }));

      return ok(sections.join("\n\n"));
    }
  );
}
