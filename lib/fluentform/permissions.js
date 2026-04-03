import { dbQuery, t, z, ok, err, safeInt, safeSection, wpCli } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_permissions",
    "FluentForm permission management: list managers, check user access, see who can access a form, view route policies.",
    {
      action: z.enum(["managers", "by_user", "by_form", "capabilities", "form_policies"]),
      user_id: z.coerce.number().optional().describe("WordPress user ID"),
      form_id: z.coerce.number().optional().describe("Form ID"),
    },
    async ({ action, user_id, form_id }) => {
      const uid = user_id ? safeInt(user_id) : null;
      const fid = form_id ? safeInt(form_id) : null;

      switch (action) {
        case "managers": {
          // Get all users with _fluent_forms_has_role = 1
          const managers = dbQuery(
            `SELECT u.ID, u.display_name, u.user_email,
             (SELECT meta_value FROM ${t("usermeta")} WHERE user_id = u.ID AND meta_key = '_fluent_forms_has_specific_forms_permission') as specific_forms,
             (SELECT meta_value FROM ${t("usermeta")} WHERE user_id = u.ID AND meta_key = '_fluent_forms_allowed_forms') as allowed_forms
             FROM ${t("users")} u
             JOIN ${t("usermeta")} um ON um.user_id = u.ID
             WHERE um.meta_key = '_fluent_forms_has_role' AND um.meta_value = '1'
             ORDER BY u.display_name`
          );

          // Get their FluentForm capabilities
          const managerIds = [];
          const lines = managers.split("\n").filter(l => l.trim() && !l.startsWith("ID"));
          for (const line of lines) {
            const idMatch = line.match(/^(\d+)/);
            if (idMatch) managerIds.push(idMatch[1]);
          }

          const sections = ["=== FLUENTFORM MANAGERS ===", managers];

          if (managerIds.length > 0) {
            sections.push("\n=== MANAGER CAPABILITIES ===");
            for (const mid of managerIds) {
              const caps = dbQuery(
                `SELECT u.display_name, um.meta_value as capabilities
                 FROM ${t("users")} u
                 JOIN ${t("usermeta")} um ON um.user_id = u.ID AND um.meta_key = '${t("").replace(/_$/, "")}_capabilities'
                 WHERE u.ID = ${mid}`
              );
              // Extract fluentform_ capabilities
              const ffCaps = [];
              const capMatches = caps.matchAll(/fluentform_([a-z_]+)/g);
              for (const m of capMatches) ffCaps.push(m[0]);
              sections.push(`User ${mid}: ${ffCaps.join(", ") || "none"}`);
            }
          }

          return ok(sections.join("\n"));
        }

        case "by_user": {
          if (!uid) return err("user_id required");
          const sections = [];

          sections.push(safeSection("USER INFO", () =>
            dbQuery(`SELECT ID, display_name, user_email FROM ${t("users")} WHERE ID = ${uid}`)
          ));

          sections.push(safeSection("IS FLUENTFORM MANAGER", () =>
            dbQuery(`SELECT meta_value as is_manager FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '_fluent_forms_has_role'`)
          ));

          sections.push(safeSection("SPECIFIC FORMS RESTRICTION", () =>
            dbQuery(`SELECT meta_value as has_restriction FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '_fluent_forms_has_specific_forms_permission'`)
          ));

          sections.push(safeSection("ALLOWED FORM IDS", () => {
            const raw = dbQuery(`SELECT meta_value FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '_fluent_forms_allowed_forms'`);
            // Parse serialized PHP array to show form IDs
            const ids = [];
            const matches = raw.matchAll(/i:(\d+)/g);
            for (const m of matches) ids.push(m[1]);
            if (ids.length === 0) return "All forms (no restriction)";
            // Get form titles
            return dbQuery(`SELECT id, title FROM ${t("fluentform_forms")} WHERE id IN (${ids.join(",")}) ORDER BY id`);
          }));

          sections.push(safeSection("CAPABILITIES", () => {
            const caps = dbQuery(
              `SELECT meta_value FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '${t("").replace(/_$/, "")}_capabilities'`
            );
            const ffCaps = [];
            const matches = caps.matchAll(/"(fluentform_[a-z_]+)";b:1/g);
            for (const m of matches) ffCaps.push(m[1]);
            return ffCaps.length > 0 ? ffCaps.join("\n") : "No FluentForm capabilities";
          }));

          return ok(sections.join("\n\n"));
        }

        case "by_form": {
          if (!fid) return err("form_id required");
          const sections = [];

          sections.push(safeSection(`FORM ${fid} INFO`, () =>
            dbQuery(`SELECT id, title, status FROM ${t("fluentform_forms")} WHERE id = ${fid}`)
          ));

          // Find all managers who have access to this form
          // Either: no specific_forms restriction (access to all) OR this form_id in their allowed list
          sections.push(safeSection("MANAGERS WITH ACCESS", () => {
            const allManagers = dbQuery(
              `SELECT u.ID, u.display_name, u.user_email,
               (SELECT meta_value FROM ${t("usermeta")} WHERE user_id = u.ID AND meta_key = '_fluent_forms_has_specific_forms_permission') as specific_forms,
               (SELECT meta_value FROM ${t("usermeta")} WHERE user_id = u.ID AND meta_key = '_fluent_forms_allowed_forms') as allowed_forms
               FROM ${t("users")} u
               JOIN ${t("usermeta")} um ON um.user_id = u.ID
               WHERE um.meta_key = '_fluent_forms_has_role' AND um.meta_value = '1'`
            );

            const results = [];
            const lines = allManagers.split("\n").filter(l => l.trim() && !l.startsWith("ID"));
            for (const line of lines) {
              const parts = line.split("\t");
              const userId = parts[0]?.trim();
              const name = parts[1]?.trim();
              const specificForms = parts[3]?.trim();
              const allowedForms = parts[4]?.trim();

              if (specificForms !== "yes") {
                results.push(`${userId}\t${name}\tALL FORMS (no restriction)`);
              } else if (allowedForms && allowedForms.includes(`${fid}`)) {
                results.push(`${userId}\t${name}\tSPECIFIC (includes form ${fid})`);
              } else {
                results.push(`${userId}\t${name}\tNO ACCESS (restricted, form ${fid} not in list)`);
              }
            }
            return results.length > 0 ? results.join("\n") : "No managers found (only administrators have access)";
          }));

          // Admins always have access
          sections.push(safeSection("ADMINISTRATORS (always have access)", () =>
            dbQuery(
              `SELECT u.ID, u.display_name, u.user_email
               FROM ${t("users")} u
               JOIN ${t("usermeta")} um ON um.user_id = u.ID AND um.meta_key = '${t("").replace(/_$/, "")}_capabilities'
               WHERE um.meta_value LIKE '%administrator%'
               ORDER BY u.display_name`
            )
          ));

          return ok(sections.join("\n\n"));
        }

        case "capabilities": {
          return ok(
            `=== FLUENTFORM PERMISSION SET ===
fluentform_dashboard_access  — Can see the FluentForm dashboard
fluentform_forms_manager     — Can create/edit/delete forms
fluentform_entries_viewer    — Can view form submissions (read-only)
fluentform_manage_entries    — Can edit/delete/export submissions
fluentform_view_payments     — Can view payment data (read-only)
fluentform_manage_payments   — Can manage payments (refund, etc.)
fluentform_settings_manager  — Can manage global settings
fluentform_full_access       — Full access to all FluentForm features

=== FORM-LEVEL RESTRICTIONS ===
_fluent_forms_has_role                        — User is a FluentForm manager (usermeta)
_fluent_forms_has_specific_forms_permission   — "yes" = restricted to specific forms (usermeta)
_fluent_forms_allowed_forms                   — Array of allowed form IDs (usermeta)
_fluentform_form_permission                   — Global form permission config (option)`
          );
        }

        case "form_policies": {
          // Show policy → route mapping by reading the routes file
          const sections = [];
          sections.push("=== SUBMISSION ROUTES → SubmissionPolicy ===");
          sections.push(`GET    /submissions/{entry_id}                    → verifyRequest → resolveFormId()
DELETE /submissions/{entry_id}                    → remove → resolveFormId()
POST   /submissions/{entry_id}/status             → updateStatus → resolveFormId()
POST   /submissions/{entry_id}/is-favorite        → toggleIsFavorite → resolveFormId()
GET    /submissions/{entry_id}/notes              → verifyRequest → resolveFormId()
POST   /submissions/{entry_id}/notes              → store → resolveFormId()
GET    /submissions/{entry_id}/logs               → verifyRequest → resolveFormId()
DELETE /submissions/{entry_id}/logs               → remove → resolveFormId()
POST   /submissions/{entry_id}/update-user        → updateSubmissionUser → resolveFormId()`);

          sections.push("\n=== FORM ROUTES → FormPolicy ===");
          sections.push(`GET    /forms                                     → verifyRequest (form_id from query)
POST   /forms                                     → store
GET    /forms/{form_id}                            → verifyRequest
PUT    /forms/{form_id}                            → update
DELETE /forms/{form_id}                            → remove`);

          sections.push("\n=== GLOBAL SETTINGS → GlobalSettingsPolicy ===");
          sections.push("All /global-settings/* routes → requires fluentform_settings_manager");

          sections.push("\n=== ROLE MANAGER → RoleManagerPolicy ===");
          sections.push("All /roles/* and /managers/* routes → requires fluentform_full_access");

          sections.push("\n=== KEY: resolveFormId() ===");
          sections.push("When entry_id exists in route, form_id is derived from the submission's actual form_id in DB — ignores request form_id parameter. This prevents BOLA/IDOR attacks where attacker spoofs form_id.");

          return ok(sections.join("\n"));
        }

        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
