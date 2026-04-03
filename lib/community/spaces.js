import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcom_spaces",
    "Query Fluent Community spaces: list spaces with member counts, space details, memberships.",
    {
      action: z.enum(["list", "detail", "members", "courses"]),
      space_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, space_id, limit }) => {
      const lim = safeInt(limit) || 25;
      const sid = space_id ? safeInt(space_id) : null;

      switch (action) {
        case "list":
          return ok(dbQuery(
            `SELECT s.id, s.title, s.slug, s.type, s.privacy, s.status, s.created_at,
             (SELECT COUNT(*) FROM ${t("fcom_space_user")} su WHERE su.space_id = s.id AND su.status = 'active') as members
             FROM ${t("fcom_spaces")} s ORDER BY s.id DESC LIMIT ${lim}`
          ));
        case "detail":
          if (!sid) return err("space_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fcom_spaces")} WHERE id = ${sid}`));
        case "members":
          if (!sid) return err("space_id required");
          return ok(dbQuery(
            `SELECT su.user_id, su.role, su.status, su.created_at, u.display_name, u.user_email
             FROM ${t("fcom_space_user")} su
             JOIN ${t("users")} u ON u.ID = su.user_id
             WHERE su.space_id = ${sid} AND su.status = 'active'
             ORDER BY su.created_at DESC LIMIT ${lim}`
          ));
        case "courses":
          return ok(dbQuery(
            `SELECT s.id, s.title, s.slug, s.status, s.created_at,
             (SELECT COUNT(*) FROM ${t("fcom_space_user")} su WHERE su.space_id = s.id AND su.status = 'active') as enrolled
             FROM ${t("fcom_spaces")} s WHERE s.type = 'course' ORDER BY s.id DESC LIMIT ${lim}`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
