import { dbQuery, t, z, ok, err, escSql, safeInt, safeSection } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_security",
    "Live security verification for FluentForm. Verify BOLA/IDOR, check permission gaps, find cross-form access issues, audit data exposure. Use this tool FIRST when investigating any FluentForm security vulnerability — it queries the live database, not source files.",
    {
      action: z.enum([
        "verify_bola",
        "permission_map",
        "cross_form_check",
        "data_exposure",
        "auth_trace",
        "submission_ownership",
      ]),
      form_id: z.coerce.number().optional().describe("Form ID (the claimed/spoofed form)"),
      submission_id: z.coerce.number().optional().describe("Submission ID being accessed"),
      user_id: z.coerce.number().optional().describe("User ID of the attacker/manager"),
      target_form_id: z.coerce.number().optional().describe("Form ID of the target (victim's form)"),
    },
    async ({ action, form_id, submission_id, user_id, target_form_id }) => {
      const fid = form_id ? safeInt(form_id) : null;
      const sid = submission_id ? safeInt(submission_id) : null;
      const uid = user_id ? safeInt(user_id) : null;
      const tfid = target_form_id ? safeInt(target_form_id) : null;

      switch (action) {
        case "verify_bola": {
          // Core BOLA check: does submission belong to the claimed form?
          if (!sid) return err("submission_id required — the submission being accessed");
          const sections = [];

          // 1. Get the submission's REAL form_id
          const sub = dbQuery(
            `SELECT id, form_id, status, user_id, ip, created_at
             FROM ${t("fluentform_submissions")} WHERE id = ${sid}`
          );
          sections.push(safeSection("SUBMISSION ACTUAL DATA", () => sub));

          // Extract real form_id
          const realFormMatch = sub.match(/form_id[:\s|]+(\d+)/i) || sub.match(/(\d+)\s/);
          const realFormId = realFormMatch ? parseInt(realFormMatch[1]) : null;

          // 2. If a claimed form_id is provided, check mismatch
          if (fid && realFormId && fid !== realFormId) {
            sections.push(safeSection("⚠️  BOLA DETECTED", () =>
              `Submission ${sid} belongs to form ${realFormId}, but request claims form_id=${fid}.\n` +
              `If authorization checks use the REQUEST form_id (${fid}) instead of the ACTUAL form_id (${realFormId}),\n` +
              `an attacker with access to form ${fid} can read/modify/delete submissions from form ${realFormId}.`
            ));
          } else if (fid && realFormId && fid === realFormId) {
            sections.push(safeSection("✓ NO BOLA", () =>
              `Submission ${sid} belongs to form ${realFormId} — matches claimed form_id=${fid}. No mismatch.`
            ));
          }

          // 3. Show what data would be exposed
          if (realFormId) {
            const formInfo = dbQuery(
              `SELECT id, title, status FROM ${t("fluentform_forms")} WHERE id = ${realFormId}`
            );
            sections.push(safeSection("TARGET FORM", () => formInfo));

            const sampleResponse = dbQuery(
              `SELECT id, response, ip, browser, device, user_id
               FROM ${t("fluentform_submissions")} WHERE id = ${sid}`
            );
            sections.push(safeSection("EXPOSED DATA (submission response + PII)", () => sampleResponse));

            const meta = dbQuery(
              `SELECT meta_key, value FROM ${t("fluentform_submission_meta")} WHERE response_id = ${sid}`
            );
            if (meta && !meta.includes("Empty")) {
              sections.push(safeSection("EXPOSED META", () => meta));
            }
          }

          return ok(sections.join("\n\n"));
        }

        case "permission_map": {
          // Full permission map: who can access what
          const sections = [];

          // All managers with their restrictions
          const managers = dbQuery(
            `SELECT u.ID, u.display_name, u.user_email,
             (SELECT meta_value FROM ${t("usermeta")} WHERE user_id = u.ID AND meta_key = '_fluent_forms_has_specific_forms_permission') as specific_forms,
             (SELECT meta_value FROM ${t("usermeta")} WHERE user_id = u.ID AND meta_key = '_fluent_forms_allowed_forms') as allowed_forms
             FROM ${t("users")} u
             JOIN ${t("usermeta")} um ON um.user_id = u.ID
             WHERE um.meta_key = '_fluent_forms_has_role' AND um.meta_value = '1'
             ORDER BY u.display_name`
          );
          sections.push(safeSection("ALL FLUENTFORM MANAGERS", () => managers));

          // All forms with submission counts
          const forms = dbQuery(
            `SELECT f.id, f.title, f.status,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id) as submissions,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id AND s.status = 'unread') as unread
             FROM ${t("fluentform_forms")} f ORDER BY f.id`
          );
          sections.push(safeSection("ALL FORMS WITH DATA", () => forms));

          // Parse manager access
          sections.push(safeSection("ACCESS MATRIX", () => {
            const lines = managers.split("\n").filter(l => l.trim() && !l.startsWith("ID"));
            const matrix = [];
            for (const line of lines) {
              const parts = line.split("\t");
              const userId = parts[0]?.trim();
              const name = parts[1]?.trim();
              const specificForms = parts[3]?.trim();
              const allowedForms = parts[4]?.trim();

              if (specificForms !== "yes") {
                matrix.push(`${name} (ID:${userId}): ALL FORMS — full access`);
              } else {
                const ids = [];
                if (allowedForms) {
                  const matches = allowedForms.matchAll(/i:(\d+)/g);
                  for (const m of matches) ids.push(m[1]);
                }
                matrix.push(`${name} (ID:${userId}): RESTRICTED to forms: ${ids.join(", ") || "none"}`);
              }
            }
            return matrix.length > 0 ? matrix.join("\n") : "No managers configured";
          }));

          // Admins
          const admins = dbQuery(
            `SELECT u.ID, u.display_name FROM ${t("users")} u
             JOIN ${t("usermeta")} um ON um.user_id = u.ID AND um.meta_key = '${t("").replace(/_$/, "")}_capabilities'
             WHERE um.meta_value LIKE '%administrator%'`
          );
          sections.push(safeSection("ADMINISTRATORS (bypass all checks)", () => admins));

          return ok(sections.join("\n\n"));
        }

        case "cross_form_check": {
          // Check if a user can access a form they shouldn't
          if (!uid) return err("user_id required — the attacker/manager user");
          if (!tfid) return err("target_form_id required — the form being attacked");
          const sections = [];

          // User info
          sections.push(safeSection("USER", () =>
            dbQuery(`SELECT ID, display_name, user_email FROM ${t("users")} WHERE ID = ${uid}`)
          ));

          // Is manager?
          const isManager = dbQuery(
            `SELECT meta_value FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '_fluent_forms_has_role'`
          );
          sections.push(safeSection("IS MANAGER", () => isManager));

          // Restriction status
          const hasRestriction = dbQuery(
            `SELECT meta_value FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '_fluent_forms_has_specific_forms_permission'`
          );
          sections.push(safeSection("HAS FORM RESTRICTION", () => hasRestriction));

          // Allowed forms
          const allowedRaw = dbQuery(
            `SELECT meta_value FROM ${t("usermeta")} WHERE user_id = ${uid} AND meta_key = '_fluent_forms_allowed_forms'`
          );
          const allowedIds = [];
          const matches = allowedRaw.matchAll(/i:(\d+)/g);
          for (const m of matches) allowedIds.push(parseInt(m[1]));
          sections.push(safeSection("ALLOWED FORMS", () =>
            allowedIds.length > 0 ? `Form IDs: ${allowedIds.join(", ")}` : "All forms (no restriction)"
          ));

          // Check target
          const targetForm = dbQuery(
            `SELECT id, title, status,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id) as submissions
             FROM ${t("fluentform_forms")} f WHERE f.id = ${tfid}`
          );
          sections.push(safeSection("TARGET FORM", () => targetForm));

          // Verdict
          const isRestricted = hasRestriction.includes("yes");
          const hasAccess = !isRestricted || allowedIds.includes(tfid);
          if (hasAccess) {
            sections.push(safeSection("VERDICT", () =>
              `User ${uid} HAS legitimate access to form ${tfid}. No BOLA needed.`
            ));
          } else {
            const targetCount = dbQuery(
              `SELECT COUNT(*) as cnt FROM ${t("fluentform_submissions")} WHERE form_id = ${tfid}`
            );
            sections.push(safeSection("⚠️  VERDICT: UNAUTHORIZED", () =>
              `User ${uid} is RESTRICTED and form ${tfid} is NOT in their allowed list.\n` +
              `Allowed forms: [${allowedIds.join(", ")}]\n` +
              `Target form ${tfid} has ${targetCount} submissions at risk.\n` +
              `If BOLA exists: user can spoof form_id=${allowedIds[0] || "?"} to access all ${targetCount} submissions.`
            ));

            // Show sample exposed data
            const sample = dbQuery(
              `SELECT id, response, ip, created_at FROM ${t("fluentform_submissions")} WHERE form_id = ${tfid} ORDER BY id DESC LIMIT 3`
            );
            sections.push(safeSection("SAMPLE EXPOSED SUBMISSIONS", () => sample));
          }

          return ok(sections.join("\n\n"));
        }

        case "data_exposure": {
          // Analyze what sensitive data exists in a form's submissions
          if (!fid) return err("form_id required");
          const sections = [];

          const formInfo = dbQuery(
            `SELECT id, title, status FROM ${t("fluentform_forms")} WHERE id = ${fid}`
          );
          sections.push(safeSection("FORM", () => formInfo));

          // Count submissions
          const counts = dbQuery(
            `SELECT COUNT(*) as total,
             SUM(CASE WHEN payment_status IS NOT NULL AND payment_status != '' THEN 1 ELSE 0 END) as has_payment,
             SUM(CASE WHEN user_id > 0 THEN 1 ELSE 0 END) as logged_in_users,
             COUNT(DISTINCT ip) as unique_ips
             FROM ${t("fluentform_submissions")} WHERE form_id = ${fid}`
          );
          sections.push(safeSection("SUBMISSION STATS", () => counts));

          // Sample response to show what fields are collected
          const sample = dbQuery(
            `SELECT response FROM ${t("fluentform_submissions")} WHERE form_id = ${fid} ORDER BY id DESC LIMIT 1`
          );
          sections.push(safeSection("SAMPLE RESPONSE (field names = data collected)", () => sample));

          // Check for sensitive field patterns
          const fields = dbQuery(`SELECT form_fields FROM ${t("fluentform_forms")} WHERE id = ${fid}`);
          const sensitivePatterns = ["email", "phone", "address", "password", "ssn", "credit_card", "card_number", "cvv", "payment", "billing", "salary", "income"];
          const found = sensitivePatterns.filter(p => fields.toLowerCase().includes(p));
          sections.push(safeSection("SENSITIVE FIELDS DETECTED", () =>
            found.length > 0 ? found.join(", ") : "None detected (check sample response manually)"
          ));

          // Check meta for additional data
          const metaKeys = dbQuery(
            `SELECT DISTINCT meta_key, COUNT(*) as cnt
             FROM ${t("fluentform_submission_meta")}
             WHERE response_id IN (SELECT id FROM ${t("fluentform_submissions")} WHERE form_id = ${fid})
             GROUP BY meta_key ORDER BY cnt DESC`
          );
          sections.push(safeSection("SUBMISSION META KEYS (additional exposed data)", () => metaKeys));

          // PII exposure summary
          sections.push(safeSection("EXPOSURE RISK", () =>
            `IP addresses: YES (stored in submissions.ip)\n` +
            `Browser/device fingerprint: YES (stored in submissions.browser, device)\n` +
            `User ID linkage: YES if logged in (submissions.user_id)\n` +
            `Form field data: ${found.length > 0 ? `HIGH — contains: ${found.join(", ")}` : "Check sample response"}\n` +
            `Payment data: ${counts.includes("has_payment") ? "YES" : "Check payment_status column"}`
          ));

          return ok(sections.join("\n\n"));
        }

        case "auth_trace": {
          // Trace the authorization path for a specific request
          const sections = [];

          sections.push(safeSection("AUTHORIZATION FLOW FOR SUBMISSION ENDPOINTS", () =>
            `1. Request arrives: GET /submissions/{entry_id}?form_id={claimed_form_id}\n` +
            `2. Policy check: SubmissionPolicy->verifyRequest()\n` +
            `3. CRITICAL: Where does form_id come from?\n` +
            `   - SECURE: form_id = Submission::find(entry_id)->form_id (from DB)\n` +
            `   - VULNERABLE: form_id = request->get('form_id') (from attacker)\n` +
            `4. Permission check: does user have access to that form_id?\n` +
            `5. If form_id comes from request, attacker spoofs it → BOLA`
          ));

          sections.push(safeSection("AFFECTED ENDPOINTS (if BOLA exists)", () =>
            `GET    /fluentform/v1/submissions/{id}?form_id=X     → Read any submission\n` +
            `DELETE /fluentform/v1/submissions/{id}?form_id=X     → Delete any submission\n` +
            `POST   /fluentform/v1/submissions/{id}/status?form_id=X → Change status\n` +
            `POST   /fluentform/v1/submissions/{id}/notes?form_id=X  → Add notes\n` +
            `POST   /fluentform/v1/submissions/{id}/update-user?form_id=X → Change user\n` +
            `GET    /fluentform/v1/submissions/{id}/notes?form_id=X  → Read notes\n` +
            `GET    /fluentform/v1/submissions/{id}/logs?form_id=X   → Read logs`
          ));

          // Check if resolveFormId exists and what it does
          sections.push(safeSection("KEY FUNCTION: resolveFormId()", () =>
            `This method determines which form_id is used for authorization.\n` +
            `SECURE implementation: resolveFormId() should query the submission from DB and use its real form_id.\n` +
            `VULNERABLE implementation: resolveFormId() trusts request->get('form_id') parameter.\n\n` +
            `Use fluent_hooks to find implementation:\n` +
            `  action: "search", query: "resolveFormId", scope: "fluentform"`
          ));

          // If specific IDs provided, do a live check
          if (sid && fid) {
            const realForm = dbQuery(
              `SELECT form_id FROM ${t("fluentform_submissions")} WHERE id = ${sid}`
            );
            sections.push(safeSection("LIVE CHECK", () => {
              const match = realForm.match(/(\d+)/);
              const real = match ? match[1] : "unknown";
              if (String(fid) !== real) {
                return `⚠️  Submission ${sid} real form_id=${real}, claimed=${fid} — MISMATCH.\n` +
                  `If resolveFormId() uses request form_id, this is exploitable.`;
              }
              return `Submission ${sid} form_id=${real} matches claimed=${fid}. Try with a different submission.`;
            }));
          }

          return ok(sections.join("\n\n"));
        }

        case "submission_ownership": {
          // Bulk check: find submissions that don't belong to a form
          if (!fid) return err("form_id required — the form attacker has access to");
          const sections = [];

          // Submissions belonging to this form
          const ownSubs = dbQuery(
            `SELECT COUNT(*) as count FROM ${t("fluentform_submissions")} WHERE form_id = ${fid}`
          );
          sections.push(safeSection(`FORM ${fid} OWN SUBMISSIONS`, () => ownSubs));

          // All other submissions (potential targets)
          const otherSubs = dbQuery(
            `SELECT form_id, COUNT(*) as submissions,
             (SELECT title FROM ${t("fluentform_forms")} WHERE id = s.form_id) as form_title
             FROM ${t("fluentform_submissions")} s
             WHERE form_id != ${fid}
             GROUP BY form_id ORDER BY submissions DESC`
          );
          sections.push(safeSection("OTHER FORMS' SUBMISSIONS (attack targets)", () => otherSubs));

          // Total exposure
          const totalOther = dbQuery(
            `SELECT COUNT(*) as total_exposed FROM ${t("fluentform_submissions")} WHERE form_id != ${fid}`
          );
          sections.push(safeSection("TOTAL EXPOSURE", () =>
            `With BOLA on form ${fid}, attacker can access ${totalOther} submissions across all other forms.\n` +
            `Attack: GET /submissions/{target_id}?form_id=${fid} for any target_id.`
          ));

          // Sample target IDs
          const targets = dbQuery(
            `SELECT id, form_id, status, created_at
             FROM ${t("fluentform_submissions")}
             WHERE form_id != ${fid}
             ORDER BY id DESC LIMIT 10`
          );
          sections.push(safeSection("SAMPLE TARGET SUBMISSION IDs", () => targets));

          return ok(sections.join("\n\n"));
        }

        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
