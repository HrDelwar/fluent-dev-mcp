import { dbQuery, t, z, ok, err, safeInt, safeSection } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_acf_mappings",
    "Show FluentForm ↔ ACF field mappings: which forms write to which ACF fields via post feeds and user registration feeds.",
    {
      action: z.enum(["list", "by_form", "post_feeds", "user_feeds"]),
      form_id: z.coerce.number().optional(),
    },
    async ({ action, form_id }) => {
      const fid = form_id ? safeInt(form_id) : null;

      switch (action) {
        case "list": {
          const postFeeds = dbQuery(
            `SELECT fm.form_id, f.title as form_title, fm.meta_key, LEFT(fm.value, 500) as mapping_preview
             FROM ${t("fluentform_form_meta")} fm
             JOIN ${t("fluentform_forms")} f ON f.id = fm.form_id
             WHERE fm.meta_key = 'postFeeds' AND fm.value LIKE '%acf%'
             ORDER BY fm.form_id`
          );
          const userFeeds = dbQuery(
            `SELECT fm.form_id, f.title as form_title, fm.meta_key, LEFT(fm.value, 500) as mapping_preview
             FROM ${t("fluentform_form_meta")} fm
             JOIN ${t("fluentform_forms")} f ON f.id = fm.form_id
             WHERE fm.meta_key = 'user_registration_feeds' AND fm.value LIKE '%acf%'
             ORDER BY fm.form_id`
          );
          return ok(`=== FORMS WITH ACF POST FEED MAPPINGS ===\n${postFeeds}\n\n=== FORMS WITH ACF USER REGISTRATION MAPPINGS ===\n${userFeeds}`);
        }

        case "by_form": {
          if (!fid) return err("form_id required");
          const sections = [];
          sections.push(safeSection("Post Feed ACF Mappings", () =>
            dbQuery(`SELECT value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = 'postFeeds'`)
          ));
          sections.push(safeSection("User Registration ACF Mappings", () =>
            dbQuery(`SELECT value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = 'user_registration_feeds'`)
          ));
          sections.push(safeSection("Form Fields", () =>
            dbQuery(`SELECT form_fields FROM ${t("fluentform_forms")} WHERE id = ${fid}`)
          ));
          return ok(sections.join("\n\n"));
        }

        case "post_feeds": {
          let where = "fm.meta_key = 'postFeeds'";
          if (fid) where += ` AND fm.form_id = ${fid}`;
          return ok(dbQuery(
            `SELECT fm.form_id, f.title as form_title, fm.value as feed_config
             FROM ${t("fluentform_form_meta")} fm
             JOIN ${t("fluentform_forms")} f ON f.id = fm.form_id
             WHERE ${where} ORDER BY fm.form_id`
          ));
        }

        case "user_feeds": {
          let where = "fm.meta_key = 'user_registration_feeds'";
          if (fid) where += ` AND fm.form_id = ${fid}`;
          return ok(dbQuery(
            `SELECT fm.form_id, f.title as form_title, fm.value as feed_config
             FROM ${t("fluentform_form_meta")} fm
             JOIN ${t("fluentform_forms")} f ON f.id = fm.form_id
             WHERE ${where} ORDER BY fm.form_id`
          ));
        }

        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
