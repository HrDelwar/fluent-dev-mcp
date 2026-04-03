import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcom_media",
    "Query Fluent Community media archive: uploaded files, attachments, storage usage.",
    {
      action: z.enum(["recent", "by_user", "by_type", "storage_stats"]),
      user_id: z.coerce.number().optional(),
      media_type: z.string().optional().describe("Filter: image, video, document"),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, user_id, media_type, limit }) => {
      const lim = safeInt(limit) || 25;
      const uid = user_id ? safeInt(user_id) : null;

      switch (action) {
        case "recent":
          return ok(dbQuery(`SELECT * FROM ${t("fcom_media_archive")} ORDER BY id DESC LIMIT ${lim}`));
        case "by_user":
          if (!uid) return err("user_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fcom_media_archive")} WHERE user_id = ${uid} ORDER BY id DESC LIMIT ${lim}`));
        case "by_type": {
          if (!media_type) return err("media_type required");
          const mt = escSql(media_type);
          return ok(dbQuery(`SELECT * FROM ${t("fcom_media_archive")} WHERE media_type LIKE '%${mt}%' ORDER BY id DESC LIMIT ${lim}`));
        }
        case "storage_stats":
          return ok(dbQuery(
            `SELECT
             COUNT(*) as total_files,
             ROUND(SUM(file_size) / 1024 / 1024, 2) as total_mb,
             COUNT(DISTINCT user_id) as unique_uploaders
             FROM ${t("fcom_media_archive")}`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
