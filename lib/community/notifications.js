import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcom_notifications",
    "Fluent Community notifications: queue, delivery status, unread counts.",
    {
      action: z.enum(["recent", "by_user", "unread_counts"]),
      user_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, user_id, limit }) => {
      const lim = safeInt(limit) || 25;
      const uid = user_id ? safeInt(user_id) : null;

      switch (action) {
        case "recent":
          return ok(dbQuery(`SELECT id, src_user_id, feed_id, space_id, action, content, created_at FROM ${t("fcom_notifications")} ORDER BY id DESC LIMIT ${lim}`));
        case "by_user":
          if (!uid) return err("user_id required");
          return ok(dbQuery(
            `SELECT n.id, n.action, n.content, nu.is_read, n.created_at
             FROM ${t("fcom_notification_users")} nu
             JOIN ${t("fcom_notifications")} n ON n.id = nu.notification_id
             WHERE nu.user_id = ${uid} ORDER BY n.id DESC LIMIT ${lim}`
          ));
        case "unread_counts":
          return ok(dbQuery(
            `SELECT nu.user_id, u.display_name, COUNT(*) as unread
             FROM ${t("fcom_notification_users")} nu
             JOIN ${t("users")} u ON u.ID = nu.user_id
             WHERE nu.is_read = 0
             GROUP BY nu.user_id ORDER BY unread DESC LIMIT ${lim}`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
