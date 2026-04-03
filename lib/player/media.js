import { dbQuery, t, z, ok, err, wpCli, safeInt, safeIdentifier } from "../wp.js";

export function register(server) {
  server.tool(
    "fp_media",
    "Query Fluent Player media: list videos/audio, presets, sources, BunnyCDN/Mux status.",
    {
      action: z.enum(["list", "detail", "presets", "by_type"]),
      media_id: z.coerce.number().optional(),
      type: z.string().optional().describe("Filter by type: video, audio"),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, media_id, type, limit }) => {
      const lim = safeInt(limit) || 25;
      const mid = media_id ? safeInt(media_id) : null;

      switch (action) {
        case "list":
          return ok(wpCli(`post list --post_type=fluent_player --format=table --fields=ID,post_title,post_status,post_date --posts_per_page=${lim}`));
        case "detail": {
          if (!mid) return err("media_id required");
          const post = wpCli(`post get ${mid} --format=json`);
          const meta = dbQuery(`SELECT meta_key, meta_value FROM ${t("postmeta")} WHERE post_id = ${mid} AND (meta_key LIKE '_flp_%' OR meta_key LIKE '_fluent_player_%')`);
          return ok(`=== POST ===\n${post}\n\n=== PLAYER META ===\n${meta}`);
        }
        case "presets":
          return ok(wpCli(`post list --post_type=fluent_player_preset --format=table --fields=ID,post_title,post_status,post_date --posts_per_page=${lim}`));
        case "by_type": {
          if (!type) return err("type required (video or audio)");
          const safeType = safeIdentifier(type);
          return ok(dbQuery(
            `SELECT p.ID, p.post_title, p.post_status, p.post_date, pm.meta_value as player_type
             FROM ${t("posts")} p
             JOIN ${t("postmeta")} pm ON pm.post_id = p.ID AND pm.meta_key = '_flp_media_type'
             WHERE p.post_type = 'fluent_player' AND pm.meta_value = '${safeType}'
             ORDER BY p.ID DESC LIMIT ${lim}`
          ));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
