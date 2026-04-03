import { dbQuery, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "ff_form_write",
    "Write FluentForm forms: create (blank, from template, post form), update title/fields, duplicate, delete.",
    {
      action: z.enum([
        "create",
        "create_with_fields",
        "create_post_form",
        "update_title",
        "update_fields",
        "duplicate",
        "delete",
      ]),
      form_id: z.coerce.number().optional().describe("Form ID (required for update/duplicate/delete)"),
      title: z.string().optional().describe("Form title"),
      fields_json: z.string().optional().describe("Form fields as JSON string"),
      template: z.string().optional().describe("For create_with_fields: contact, payment, registration, survey, multi_step"),
      post_type: z.string().optional().describe("For create_post_form: WordPress post type slug"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = input.form_id ? safeInt(input.form_id) : null;
      const ts = now();

      switch (input.action) {
        case "create": {
          const title = escSql(input.title || "Test Form");
          const fields = input.fields_json ? escSql(input.fields_json) : escSql("[]");
          dbWrite(`INSERT INTO ${t("fluentform_forms")} (title, status, form_fields, created_at, updated_at) VALUES ('${title}', 'published', '${fields}', '${ts}', '${ts}')`);
          return ok(`Form created:\n${dbQuery(`SELECT id, title, status, created_at FROM ${t("fluentform_forms")} ORDER BY id DESC LIMIT 1`)}`);
        }

        case "create_with_fields": {
          const templates = {
            contact: JSON.stringify([
              { element: "input_name", data: { label: "Name", element_class: "ff-el-group", attributes: { type: "text", name: "names", placeholder: "Your Name" } } },
              { element: "input_email", data: { label: "Email", element_class: "ff-el-group", attributes: { type: "email", name: "email", placeholder: "Your Email" } } },
              { element: "input_text", data: { label: "Subject", element_class: "ff-el-group", attributes: { type: "text", name: "subject", placeholder: "Subject" } } },
              { element: "textarea", data: { label: "Message", element_class: "ff-el-group", attributes: { name: "message", placeholder: "Your Message", rows: 5 } } },
              { element: "button", data: { label: "", btn_text: "Submit", element_class: "ff-el-group", attributes: { type: "submit" } } },
            ]),
            payment: JSON.stringify([
              { element: "input_name", data: { label: "Full Name", attributes: { name: "names" } } },
              { element: "input_email", data: { label: "Email", attributes: { name: "email" } } },
              { element: "payment_item", data: { label: "Payment Item", attributes: { name: "payment_input" }, settings: { pricing_type: "single", payment_amount: "10.00" } } },
              { element: "payment_method", data: { label: "Payment Method", attributes: { name: "payment_method" } } },
              { element: "button", data: { btn_text: "Pay Now", attributes: { type: "submit" } } },
            ]),
            registration: JSON.stringify([
              { element: "input_text", data: { label: "Username", attributes: { name: "username", placeholder: "Choose a username" } } },
              { element: "input_email", data: { label: "Email", attributes: { name: "email" } } },
              { element: "input_password", data: { label: "Password", attributes: { name: "password" } } },
              { element: "input_name", data: { label: "Full Name", attributes: { name: "names" } } },
              { element: "button", data: { btn_text: "Register", attributes: { type: "submit" } } },
            ]),
            survey: JSON.stringify([
              { element: "ratings", data: { label: "How would you rate us?", attributes: { name: "rating" } } },
              { element: "select", data: { label: "How did you hear about us?", attributes: { name: "source" }, options: { "Social Media": "Social Media", "Search Engine": "Search Engine", "Friend": "Friend", "Other": "Other" } } },
              { element: "textarea", data: { label: "Any suggestions?", attributes: { name: "suggestions", rows: 4 } } },
              { element: "button", data: { btn_text: "Submit Feedback", attributes: { type: "submit" } } },
            ]),
            multi_step: JSON.stringify([
              { element: "form_step", data: { label: "Step 1 - Personal Info" } },
              { element: "input_name", data: { label: "Name", attributes: { name: "names" } } },
              { element: "input_email", data: { label: "Email", attributes: { name: "email" } } },
              { element: "form_step", data: { label: "Step 2 - Details" } },
              { element: "input_text", data: { label: "Company", attributes: { name: "company" } } },
              { element: "textarea", data: { label: "Message", attributes: { name: "message" } } },
              { element: "button", data: { btn_text: "Submit", attributes: { type: "submit" } } },
            ]),
          };
          const tmpl = input.template || "contact";
          const fields = templates[tmpl];
          if (!fields) return err(`Unknown template: ${tmpl}. Available: contact, payment, registration, survey, multi_step`);
          const title = escSql(input.title || `Test ${tmpl.charAt(0).toUpperCase() + tmpl.slice(1)} Form`);
          dbWrite(`INSERT INTO ${t("fluentform_forms")} (title, status, type, form_fields, created_at, updated_at) VALUES ('${title}', 'published', 'form', '${escSql(fields)}', '${ts}', '${ts}')`);
          return ok(`${tmpl} form created:\n${dbQuery(`SELECT id, title, status FROM ${t("fluentform_forms")} ORDER BY id DESC LIMIT 1`)}`);
        }

        case "create_post_form": {
          const postType = safeIdentifier(input.post_type || "post");
          const title = escSql(input.title || `${postType} Update Form`);
          const fields = JSON.stringify([
            { element: "post_selection", data: { label: `Select ${postType}`, element_class: "ff-el-group", attributes: { name: "post_selection" }, settings: { post_type: postType, enable_search: true } } },
            { element: "input_text", data: { label: "Title", attributes: { name: "post_title", placeholder: "Post title" } } },
            { element: "textarea", data: { label: "Content", attributes: { name: "post_content", rows: 5 } } },
            { element: "button", data: { btn_text: "Update", attributes: { type: "submit" } } },
          ]);
          dbWrite(`INSERT INTO ${t("fluentform_forms")} (title, status, type, form_fields, created_at, updated_at) VALUES ('${title}', 'published', 'post', '${escSql(fields)}', '${ts}', '${ts}')`);
          const newForm = dbQuery(`SELECT id, title, status FROM ${t("fluentform_forms")} ORDER BY id DESC LIMIT 1`);
          const newFormId = newForm.match(/(\d+)/)?.[1];

          if (newFormId) {
            const feed = {
              post_type: postType,
              post_status: "publish",
              post_title: "{inputs.post_title}",
              post_content: "{inputs.post_content}",
              acf_mappings: { general: [], advanced: [] },
              advanced_acf_mappings: [],
              enabled: true,
              feed_name: `${postType} Feed`,
            };
            dbWrite(`INSERT INTO ${t("fluentform_form_meta")} (form_id, meta_key, value) VALUES (${newFormId}, 'postFeeds', '${escSql(JSON.stringify([feed]))}')`);
          }
          return ok(`Post form created with post feed:\n${newForm}`);
        }

        case "update_title": {
          if (!fid) return err("form_id required");
          if (!input.title) return err("title required");
          dbWrite(`UPDATE ${t("fluentform_forms")} SET title = '${escSql(input.title)}', updated_at = '${ts}' WHERE id = ${fid}`);
          return ok(`Form ${fid} title updated to: ${input.title}`);
        }

        case "update_fields": {
          if (!fid) return err("form_id required");
          if (!input.fields_json) return err("fields_json required");
          dbWrite(`UPDATE ${t("fluentform_forms")} SET form_fields = '${escSql(input.fields_json)}', updated_at = '${ts}' WHERE id = ${fid}`);
          return ok(`Form ${fid} fields updated.`);
        }

        case "duplicate": {
          if (!fid) return err("form_id required");
          dbWrite(
            `INSERT INTO ${t("fluentform_forms")} (title, status, form_fields, has_payment, type, conditions, appearance_settings, created_at, updated_at)
             SELECT CONCAT(title, ' (Copy)'), status, form_fields, has_payment, type, conditions, appearance_settings, '${ts}', '${ts}'
             FROM ${t("fluentform_forms")} WHERE id = ${fid}`
          );
          return ok(`Form duplicated:\n${dbQuery(`SELECT id, title, status FROM ${t("fluentform_forms")} ORDER BY id DESC LIMIT 1`)}`);
        }

        case "delete": {
          if (!fid) return err("form_id required");
          dbWrite(`DELETE FROM ${t("fluentform_submission_meta")} WHERE response_id IN (SELECT id FROM ${t("fluentform_submissions")} WHERE form_id = ${fid})`);
          dbWrite(`DELETE FROM ${t("fluentform_entry_details")} WHERE form_id = ${fid}`);
          dbWrite(`DELETE FROM ${t("fluentform_submissions")} WHERE form_id = ${fid}`);
          dbWrite(`DELETE FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid}`);
          dbWrite(`DELETE FROM ${t("fluentform_form_analytics")} WHERE form_id = ${fid}`);
          dbWrite(`DELETE FROM ${t("fluentform_logs")} WHERE parent_source_id = ${fid} AND source_type = 'submission_item'`);
          dbWrite(`DELETE FROM ${t("fluentform_forms")} WHERE id = ${fid}`);
          return ok(`Form ${fid} and ALL related data (submissions, meta, analytics, logs) deleted.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
