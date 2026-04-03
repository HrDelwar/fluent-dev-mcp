import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcom_members",
    "Query Fluent Community members: profiles, activity, space memberships.",
    {
      action: z.enum(["list", "profile", "activity", "spaces"]),
      user_id: z.coerce.number().optional(),
      search: z.string().optional().describe("Search by name or email"),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, user_id, search, limit }) => {
      const lim = safeInt(limit) || 25;
      const uid = user_id ? safeInt(user_id) : null;

      switch (action) {
        case "list": {
          let searchWhere = "";
          if (search) {
            const s = escSql(search);
            searchWhere = `AND (u.display_name LIKE '%${s}%' OR u.user_email LIKE '%${s}%')`;
          }
          return ok(dbQuery(
            `SELECT u.ID, u.display_name, u.user_email, u.user_registered,
             (SELECT COUNT(*) FROM ${t("fcom_posts")} p WHERE p.user_id = u.ID) as posts,
             (SELECT COUNT(*) FROM ${t("fcom_space_user")} su WHERE su.user_id = u.ID AND su.status = 'active') as spaces
             FROM ${t("users")} u
             WHERE EXISTS (SELECT 1 FROM ${t("fcom_xprofile")} x WHERE x.user_id = u.ID)
             ${searchWhere}
             ORDER BY u.user_registered DESC LIMIT ${lim}`
          ));
        }
        case "profile": {
          if (!uid) return err("user_id required");
          const user = dbQuery(`SELECT ID, user_login, user_email, display_name, user_registered FROM ${t("users")} WHERE ID = ${uid}`);
          const xprofile = dbQuery(`SELECT * FROM ${t("fcom_xprofile")} WHERE user_id = ${uid}`);
          return ok(`=== USER ===\n${user}\n\n=== XPROFILE ===\n${xprofile}`);
        }
        case "activity":
          if (!uid) return err("user_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fcom_user_activities")} WHERE user_id = ${uid} ORDER BY id DESC LIMIT ${lim}`));
        case "spaces":
          if (!uid) return err("user_id required");
          return ok(dbQuery(
            `SELECT su.space_id, s.title, s.type, su.role, su.status, su.created_at
             FROM ${t("fcom_space_user")} su
             JOIN ${t("fcom_spaces")} s ON s.id = su.space_id
             WHERE su.user_id = ${uid} ORDER BY su.created_at DESC`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
