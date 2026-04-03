import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_smartcodes",
    "List available FluentForm smartcodes including {acf.*} for a form. Shows what dynamic values can be used in notifications, confirmations, and post feeds.",
    {
      form_id: z.coerce.number().optional().describe("Form ID to get form-specific smartcodes"),
      post_type: z.string().optional().describe("Post type to get available ACF smartcodes: post, page, or custom types"),
    },
    async ({ form_id, post_type }) => {
      const sections = [];

      // Standard smartcodes
      sections.push("=== STANDARD SMARTCODES ===");
      sections.push(`{wp.admin_email} — Admin email
{wp.site_url} — Site URL
{wp.site_title} — Site title
{all_data} — All submitted data formatted
{all_data_without_hidden_fields} — Visible fields only
{submission.id} — Submission ID
{submission.serial_number} — Serial number
{submission.payment_total} — Payment total
{submission.payment_status} — Payment status
{submission.created_at} — Submission date
{user.ID} — Current user ID
{user.display_name} — Current user name
{user.user_email} — Current user email
{browser.name} — Browser name
{browser.platform} — OS platform
{ip} — Submitter IP`);

      // Post smartcodes
      sections.push("\n=== POST SMARTCODES ===");
      sections.push(`{post.ID} — Post ID
{post.post_title} — Post title
{post.post_content} — Post content
{post.post_excerpt} — Post excerpt
{post.post_permalink} — Post URL
{post.post_author} — Author ID
{post.post_date} — Post date
{post.featured_image} — Featured image URL`);

      // ACF smartcodes
      if (post_type) {
        const acfFields = dbQuery(
          `SELECT f.post_title as label, f.post_excerpt as field_name
           FROM ${t("posts")} f
           JOIN ${t("posts")} g ON g.ID = f.post_parent
           WHERE f.post_type = 'acf-field'
           AND g.post_type = 'acf-field-group'
           AND g.post_status = 'publish'
           AND g.post_content LIKE '%${escSql(post_type)}%'
           ORDER BY g.post_title, f.menu_order`
        );
        sections.push(`\n=== ACF SMARTCODES FOR POST TYPE: ${post_type} ===`);
        const lines = acfFields.split("\n").filter(l => l.trim() && !l.startsWith("label"));
        for (const line of lines) {
          const parts = line.split("\t");
          if (parts.length >= 2) {
            const label = parts[0]?.trim();
            const name = parts[1]?.trim();
            if (name) sections.push(`{acf.${name}} — ${label}`);
          }
        }
        if (lines.length === 0) sections.push("No ACF fields found for this post type.");
      } else {
        sections.push("\n=== ACF SMARTCODES ===");
        sections.push("{acf.field_name} — Any ACF field value from the selected post");
        sections.push("(Pass post_type param to see specific available fields)");
      }

      // Form-specific input smartcodes
      if (form_id) {
        const fid = safeInt(form_id);
        const fields = dbQuery(`SELECT form_fields FROM ${t("fluentform_forms")} WHERE id = ${fid}`);
        sections.push(`\n=== FORM INPUT SMARTCODES (form ${fid}) ===`);
        const nameMatches = fields.matchAll(/"name"\s*:\s*"([^"]+)"/g);
        for (const match of nameMatches) {
          sections.push(`{inputs.${match[1]}}`);
        }
      }

      return ok(sections.join("\n"));
    }
  );
}
