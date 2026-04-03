import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcom_courses",
    "Fluent Community course analytics: enrollment, completion rates, student progress.",
    {
      action: z.enum(["list", "enrollments", "progress", "completion_stats"]),
      space_id: z.coerce.number().optional().describe("Course space ID"),
      user_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, space_id, user_id, limit }) => {
      const lim = safeInt(limit) || 25;
      const sid = space_id ? safeInt(space_id) : null;
      const uid = user_id ? safeInt(user_id) : null;

      switch (action) {
        case "list":
          return ok(dbQuery(
            `SELECT s.id, s.title, s.status, s.created_at,
             (SELECT COUNT(*) FROM ${t("fcom_space_user")} su WHERE su.space_id = s.id AND su.status = 'active') as enrolled
             FROM ${t("fcom_spaces")} s WHERE s.type = 'course' ORDER BY enrolled DESC LIMIT ${lim}`
          ));
        case "enrollments":
          if (!sid) return err("space_id required");
          return ok(dbQuery(
            `SELECT su.user_id, u.display_name, u.user_email, su.role, su.status, su.created_at
             FROM ${t("fcom_space_user")} su
             JOIN ${t("users")} u ON u.ID = su.user_id
             WHERE su.space_id = ${sid} ORDER BY su.created_at DESC LIMIT ${lim}`
          ));
        case "progress":
          if (!uid) return err("user_id required");
          let where = `ua.user_id = ${uid}`;
          if (sid) where += ` AND ua.space_id = ${sid}`;
          return ok(dbQuery(`SELECT * FROM ${t("fcom_user_activities")} ua WHERE ${where} ORDER BY ua.id DESC LIMIT ${lim}`));
        case "completion_stats":
          if (!sid) return err("space_id required");
          return ok(dbQuery(
            `SELECT
             COUNT(DISTINCT su.user_id) as total_enrolled,
             (SELECT COUNT(DISTINCT user_id) FROM ${t("fcom_user_activities")} WHERE space_id = ${sid}) as active_students
             FROM ${t("fcom_space_user")} su WHERE su.space_id = ${sid} AND su.status = 'active'`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
