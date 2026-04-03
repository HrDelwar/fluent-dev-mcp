import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fp_analytics",
    "Fluent Player analytics: video views, watch time, email collections, top content.",
    {
      action: z.enum(["views", "email_collections", "top_videos", "by_video"]),
      media_id: z.coerce.number().optional(),
      days: z.coerce.number().optional().default(30),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, media_id, days, limit }) => {
      const lim = safeInt(limit) || 20;
      const d = safeInt(days) || 30;
      const mid = media_id ? safeInt(media_id) : null;

      switch (action) {
        case "views": {
          let where = `created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)`;
          if (mid) where += ` AND media_id = ${mid}`;
          return ok(dbQuery(
            `SELECT media_id, COUNT(*) as views, COUNT(DISTINCT visitor_id) as unique_views
             FROM ${t("flp_visits")}
             WHERE ${where}
             GROUP BY media_id ORDER BY views DESC LIMIT ${lim}`
          ));
        }
        case "email_collections":
          return ok(dbQuery(
            `SELECT id, media_id, email, name, status, created_at
             FROM ${t("flp_email_collections")}
             ORDER BY id DESC LIMIT ${lim}`
          ));
        case "top_videos":
          return ok(dbQuery(
            `SELECT v.media_id, p.post_title, COUNT(*) as views, COUNT(DISTINCT v.visitor_id) as unique_views
             FROM ${t("flp_visits")} v
             JOIN ${t("posts")} p ON p.ID = v.media_id
             WHERE v.created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             GROUP BY v.media_id ORDER BY views DESC LIMIT ${lim}`
          ));
        case "by_video":
          if (!mid) return err("media_id required");
          return ok(dbQuery(
            `SELECT DATE(created_at) as date, COUNT(*) as views, COUNT(DISTINCT visitor_id) as unique_views
             FROM ${t("flp_visits")}
             WHERE media_id = ${mid} AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             GROUP BY DATE(created_at) ORDER BY date DESC`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
