import { runPhp, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

// FF treats a form as multi-step / payment-enabled based on whether any field
// uses one of these element names. Used in both insertForm() and appendFields()
// to set the has_payment column on the form row.
const PAYMENT_ELEMENTS = [
  "payment_method",
  "multi_payment_component",
  "subscription_payment_component",
  "custom_payment_component",
  "item_quantity_component",
];
const PAYMENT_ELEMENTS_PHP = JSON.stringify(PAYMENT_ELEMENTS);

// PHP helper functions used by every form-write action that touches fields.
// Includes a function to look up the canonical default structure for any
// FluentForm element by name (covers all core + Pro types via the filter),
// and apply per-field overrides like name/label/placeholder. By delegating
// to FF's own filter we automatically support every field type the active
// FF version exposes — no JS-side schema duplication.
const PHP_HELPERS = `
$ff_get_default_field = function($element_name, $form = null) {
  $defaults = include FLUENTFORM_DIR_PATH . '/app/Services/FormBuilder/DefaultElements.php';
  $merged = apply_filters('fluentform/editor_components', $defaults, $form);
  foreach ($merged as $cat => $items) {
    if (!is_array($items)) continue;
    if (isset($items[$element_name])) return $items[$element_name];
    foreach ($items as $k => $v) {
      if (is_array($v) && (($v['element'] ?? null) === $element_name || ($v['key'] ?? null) === $element_name)) return $v;
    }
  }
  return null;
};
$ff_apply_overrides = function($field, $overrides) {
  if (!is_array($overrides)) return $field;
  if (isset($overrides['name'])) $field['attributes']['name'] = $overrides['name'];
  if (isset($overrides['label'])) $field['settings']['label'] = $overrides['label'];
  if (isset($overrides['placeholder'])) $field['attributes']['placeholder'] = $overrides['placeholder'];
  if (isset($overrides['attributes']) && is_array($overrides['attributes'])) $field['attributes'] = array_merge($field['attributes'] ?? [], $overrides['attributes']);
  if (isset($overrides['settings']) && is_array($overrides['settings'])) $field['settings'] = array_merge($field['settings'] ?? [], $overrides['settings']);
  return $field;
};
/* Renderers in Text/TextArea/Select/Name/Checkable/DateTime concatenate
   user-supplied class/id onto base markup and assume attributes.class +
   attributes.id exist. Some canonical defaults omit these. */
$ff_normalize_field = function($f) use (&$ff_normalize_field) {
  if (!isset($f['attributes']) || !is_array($f['attributes'])) $f['attributes'] = [];
  if (!isset($f['attributes']['class'])) $f['attributes']['class'] = '';
  if (!isset($f['attributes']['id'])) $f['attributes']['id'] = '';
  $valuelessElements = ['custom_html','section_break','form_step','recaptcha','hcaptcha','turnstile','shortcode','action_hook','signature','input_name','address','tabular_grid','repeater_field','container','accordion','repeater_container'];
  if (!isset($f['attributes']['value']) && !isset($f['fields']) && !in_array($f['element'] ?? '', $valuelessElements)) {
    $f['attributes']['value'] = '';
  }
  if (isset($f['fields']) && is_array($f['fields'])) {
    foreach ($f['fields'] as $k => $sub) { if (is_array($sub)) $f['fields'][$k] = $ff_normalize_field($sub); }
  }
  return $f;
};
/* Multiple canonical defaults share the same name attribute (e.g.
   multi_payment_component, subscription_payment_component, custom_payment_component
   all default to name=payment_input). FF requires unique field names per form,
   so when an element collides with a name weve already used, append _2, _3, ... */
$ff_dedupe_name = function(&$used, $name) {
  if (!$name) return $name;
  if (!isset($used[$name])) { $used[$name] = 1; return $name; }
  $n = ++$used[$name];
  $candidate = $name . '_' . $n;
  while (isset($used[$candidate])) { $n++; $candidate = $name . '_' . $n; }
  $used[$candidate] = 1;
  $used[$name] = $n;
  return $candidate;
};
$ff_existing_names = function($form) {
  $names = [];
  if (!$form || empty($form->form_fields)) return $names;
  $ff = json_decode($form->form_fields, true);
  if (!isset($ff['fields']) || !is_array($ff['fields'])) return $names;
  foreach ($ff['fields'] as $f) {
    if (isset($f['attributes']['name'])) $names[$f['attributes']['name']] = 1;
    if (isset($f['fields']) && is_array($f['fields'])) {
      foreach ($f['fields'] as $sub) {
        if (isset($sub['attributes']['name'])) $names[$sub['attributes']['name']] = 1;
      }
    }
  }
  return $names;
};
$ff_build_fields = function($specs, $form = null, $existingNames = []) use ($ff_get_default_field, $ff_apply_overrides, &$ff_normalize_field, $ff_dedupe_name) {
  $built = [];
  $used = $existingNames;
  $i = 0;
  foreach ($specs as $spec) {
    $name = is_string($spec) ? $spec : ($spec['element'] ?? null);
    if (!$name) continue;
    $field = $ff_get_default_field($name, $form);
    if (!$field) continue;
    if (is_array($spec)) $field = $ff_apply_overrides($field, $spec);
    $field = $ff_normalize_field($field);
    if (isset($field['attributes']['name']) && $field['attributes']['name'] !== '') {
      $field['attributes']['name'] = $ff_dedupe_name($used, $field['attributes']['name']);
    }
    $field['index'] = $i;
    $field['uniqElKey'] = 'el_' . str_replace('.', '', microtime(true)) . '_' . $i;
    $built[] = $field;
    $i++;
  }
  return $built;
};
$ff_default_submit = function() {
  return [
    'uniqElKey' => 'el_' . str_replace('.', '', microtime(true)) . '_submit',
    'element' => 'button',
    'attributes' => ['type' => 'submit', 'class' => ''],
    'settings' => [
      'align' => 'left',
      'button_style' => 'default',
      'container_class' => '',
      'help_message' => '',
      'background_color' => '#1a7efb',
      'button_size' => 'md',
      'color' => '#ffffff',
      'button_ui' => ['type' => 'default', 'text' => 'Submit', 'img_url' => ''],
    ],
    'editor_options' => ['title' => 'Submit Button'],
  ];
};
/* When a form has form_step elements inline, FF only treats it as multi-step
   if form_fields.stepsWrapper.stepStart + .stepEnd exist alongside fields[].
   Without it, FormBuilder.php:60 hasStepWrapper is false and the form renders
   as a single-page form even though form_step elements are present. */
$ff_steps_wrapper = function() {
  return [
    'stepStart' => [
      'element' => 'step_start',
      'attributes' => ['id' => '', 'class' => ''],
      'settings' => [
        'progress_indicator' => 'progress-bar',
        'step_titles' => [],
        'disable_auto_focus' => 'no',
        'enable_auto_slider' => 'no',
        'enable_step_data_persistency' => 'no',
        'enable_step_page_resume' => 'no',
        'step_animation' => 'slide',
      ],
      'editor_options' => ['title' => 'Start Paging'],
    ],
    'stepEnd' => [
      'element' => 'step_end',
      'attributes' => ['id' => '', 'class' => ''],
      'settings' => ['prev_btn' => ['type' => 'default', 'text' => 'Previous', 'img_url' => '']],
      'editor_options' => ['title' => 'End Paging'],
    ],
  ];
};
$ff_has_form_step = function($fields) {
  foreach ($fields as $f) { if (($f['element'] ?? '') === 'form_step') return true; }
  return false;
};
$ff_default_settings = function() {
  return [
    'confirmation' => [
      'redirectTo' => 'samePage',
      'messageToShow' => 'Thank you for your message. We will get in touch shortly.',
      'customPage' => null,
      'samePageFormBehavior' => 'hide_form',
      'customUrl' => null,
    ],
    'restrictions' => [
      'limitNumberOfEntries' => ['enabled' => false, 'numberOfEntries' => null, 'period' => 'total', 'limitReachedMsg' => 'Maximum number of entries exceeded.'],
      'scheduleForm' => ['enabled' => false, 'start' => null, 'end' => null, 'selectedDays' => ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'], 'pendingMsg' => 'Form submission is not started yet.', 'expiredMsg' => 'Form submission is now closed.'],
      'requireLogin' => ['enabled' => false, 'requireLoginMsg' => 'You must be logged in.'],
      'denyEmptySubmission' => ['enabled' => false, 'message' => 'Cannot submit empty form.'],
      'restrictForm' => ['enabled' => false, 'fields' => new stdClass()],
    ],
    'layout' => ['labelPlacement' => 'top', 'asteriskPlacement' => 'asterisk-right', 'helpMessagePlacement' => 'with_label', 'errorMessagePlacement' => 'inline', 'cssClassName' => ''],
    'delete_entry_on_submission' => 'no',
  ];
};
`;

// Templates: each entry is an array of element specs. A spec is either a
// string (element name) or an object with optional name/label/placeholder.
const TEMPLATES = {
  contact: [
    "input_name",
    "input_email",
    { element: "input_text", name: "subject", label: "Subject" },
    { element: "textarea", name: "message", label: "Message" },
  ],
  payment: [
    "input_name",
    "input_email",
    "multi_payment_component",
    "payment_method",
  ],
  registration: [
    { element: "input_text", name: "username", label: "Username", placeholder: "Choose a username" },
    "input_email",
    "input_password",
    "input_name",
  ],
  survey: [
    { element: "ratings", name: "rating", label: "How would you rate us?" },
    { element: "select", name: "source", label: "How did you hear about us?" },
    { element: "textarea", name: "suggestions", label: "Any suggestions?" },
  ],
  multi_step: [
    "form_step",
    "input_name",
    "input_email",
    "form_step",
    { element: "input_text", name: "company", label: "Company" },
    { element: "textarea", name: "message", label: "Message" },
  ],
};

function insertForm({ title, type, specs, postFeedsJson, formId }) {
  const b64Title = Buffer.from(title).toString("base64");
  const b64Specs = Buffer.from(JSON.stringify(specs)).toString("base64");
  const safeType = JSON.stringify(type);
  const postFeedsBlock = postFeedsJson
    ? `$wpdb->insert($wpdb->prefix . 'fluentform_form_meta', ['form_id' => $newId, 'meta_key' => 'postFeeds', 'value' => base64_decode('${Buffer.from(postFeedsJson).toString("base64")}')]);`
    : "";
  const code = `
    ${PHP_HELPERS}
    global $wpdb;
    $now = current_time('mysql');
    $specs = json_decode(base64_decode('${b64Specs}'), true);
    $r = $wpdb->insert($wpdb->prefix . 'fluentform_forms', [
      'title'       => base64_decode('${b64Title}'),
      'status'      => 'published',
      'type'        => ${safeType},
      'form_fields' => '{}',
      'has_payment' => 0,
      'created_by'  => get_current_user_id() ?: 1,
      'created_at'  => $now,
      'updated_at'  => $now,
    ]);
    $newId = $wpdb->insert_id;
    if ($newId) {
      $form = \\FluentForm\\App\\Models\\Form::find($newId);
      $fields = $ff_build_fields($specs, $form);
      $formFields = ['fields' => $fields, 'submitButton' => $ff_default_submit(), 'metas' => []];
      if ($ff_has_form_step($fields)) {
        $formFields['stepsWrapper'] = $ff_steps_wrapper();
      }
      $hasPayment = 0;
      foreach ($fields as $f) {
        if (in_array($f['element'] ?? '', ${PAYMENT_ELEMENTS_PHP})) { $hasPayment = 1; break; }
      }
      $wpdb->update($wpdb->prefix . 'fluentform_forms', [
        'form_fields' => json_encode($formFields),
        'has_payment' => $hasPayment,
      ], ['id' => $newId]);
      $wpdb->insert($wpdb->prefix . 'fluentform_form_meta', [
        'form_id'  => $newId,
        'meta_key' => 'formSettings',
        'value'    => json_encode($ff_default_settings()),
      ]);
    }
    ${postFeedsBlock}
    echo json_encode(['inserted' => $r, 'id' => $newId, 'fields_added' => count($fields ?? []), 'last_error' => $wpdb->last_error]);
  `;
  return runPhp(code);
}

function appendFields(formId, specs) {
  const b64 = Buffer.from(JSON.stringify(specs)).toString("base64");
  const code = `
    ${PHP_HELPERS}
    global $wpdb;
    $form = \\FluentForm\\App\\Models\\Form::find(${formId});
    if (!$form) { echo json_encode(['error' => 'form not found']); return; }
    $ff = json_decode($form->form_fields, true);
    if (!is_array($ff)) $ff = ['fields' => [], 'submitButton' => $ff_default_submit(), 'metas' => []];
    if (!isset($ff['fields']) || !is_array($ff['fields'])) $ff['fields'] = [];
    $startIndex = count($ff['fields']);
    $specs = json_decode(base64_decode('${b64}'), true);
    $existingNames = $ff_existing_names($form);
    $newFields = $ff_build_fields($specs, $form, $existingNames);
    foreach ($newFields as $i => $f) {
      $f['index'] = $startIndex + $i;
      $ff['fields'][] = $f;
    }
    if (!isset($ff['stepsWrapper']) && $ff_has_form_step($ff['fields'])) {
      $ff['stepsWrapper'] = $ff_steps_wrapper();
    }
    $hasPayment = (int) ($form->has_payment ?? 0);
    foreach ($newFields as $f) {
      if (in_array($f['element'] ?? '', ${PAYMENT_ELEMENTS_PHP})) { $hasPayment = 1; break; }
    }
    $r = $wpdb->update($wpdb->prefix . 'fluentform_forms', [
      'form_fields' => json_encode($ff),
      'has_payment' => $hasPayment,
      'updated_at'  => current_time('mysql'),
    ], ['id' => ${formId}]);
    echo json_encode(['updated' => $r, 'fields_added' => count($newFields), 'total_fields' => count($ff['fields']), 'last_error' => $wpdb->last_error]);
  `;
  return runPhp(code);
}

export function register(server) {
  server.tool(
    "ff_form_write",
    "Write FluentForm forms: create (blank, from template, or with specific fields), add fields by element name, update title/fields, duplicate, delete. Uses FF's canonical default-field defs so ALL core + Pro element types are supported.",
    {
      action: z.enum([
        "create",
        "create_with_fields",
        "create_post_form",
        "add_fields",
        "update_title",
        "update_fields",
        "duplicate",
        "delete",
      ]),
      form_id: z.coerce.number().optional().describe("Form ID (required for update/duplicate/delete/add_fields)"),
      title: z.string().optional().describe("Form title"),
      fields_json: z.string().optional().describe("Raw form fields JSON for update_fields. Must be {fields:[...], submitButton:{...}, metas:[]}"),
      template: z.string().optional().describe("For create_with_fields preset: contact, payment, registration, survey, multi_step"),
      elements: z.array(z.union([z.string(), z.object({}).passthrough()])).optional().describe("For create_with_fields/add_fields: array of element names (strings) or objects {element, name?, label?, placeholder?, attributes?, settings?}. Use ff_field_types to discover available element names."),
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
          const result = insertForm({
            title: input.title || "Test Form",
            type: "form",
            specs: [],
          });
          return ok(`Form created:\n${result}`);
        }

        case "create_with_fields": {
          let specs;
          if (input.elements && input.elements.length) {
            specs = input.elements;
          } else {
            const tmpl = input.template || "contact";
            specs = TEMPLATES[tmpl];
            if (!specs) return err(`Unknown template: ${tmpl}. Available: ${Object.keys(TEMPLATES).join(", ")}`);
          }
          const result = insertForm({
            title: input.title || (input.template ? `Test ${input.template} Form` : "Test Form"),
            type: "form",
            specs,
          });
          return ok(`Form created:\n${result}`);
        }

        case "create_post_form": {
          const postType = safeIdentifier(input.post_type || "post");
          const specs = [
            { element: "post_selection", name: "post_selection", label: `Select ${postType}`, settings: { post_type: postType, enable_search: true } },
            { element: "input_text", name: "post_title", label: "Title", placeholder: "Post title" },
            { element: "textarea", name: "post_content", label: "Content" },
          ];
          const postFeedsJson = JSON.stringify([{
            post_type: postType,
            post_status: "publish",
            post_title: "{inputs.post_title}",
            post_content: "{inputs.post_content}",
            acf_mappings: { general: [], advanced: [] },
            advanced_acf_mappings: [],
            enabled: true,
            feed_name: `${postType} Feed`,
          }]);
          const result = insertForm({
            title: input.title || `${postType} Update Form`,
            type: "post",
            specs,
            postFeedsJson,
          });
          return ok(`Post form created with post feed:\n${result}`);
        }

        case "add_fields": {
          if (!fid) return err("form_id required");
          if (!input.elements || !input.elements.length) return err("elements array required");
          return ok(`Fields added to form ${fid}:\n${appendFields(fid, input.elements)}`);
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
          const b64 = Buffer.from(input.fields_json).toString("base64");
          const code = `
            global $wpdb;
            $r = $wpdb->update(
              $wpdb->prefix . 'fluentform_forms',
              ['form_fields' => base64_decode('${b64}'), 'updated_at' => current_time('mysql')],
              ['id' => ${fid}]
            );
            echo json_encode(['updated' => $r, 'last_error' => $wpdb->last_error]);
          `;
          return ok(`Form ${fid} fields updated:\n${runPhp(code)}`);
        }

        case "duplicate": {
          if (!fid) return err("form_id required");
          const code = `
            global $wpdb;
            $now = current_time('mysql');
            $wpdb->query($wpdb->prepare(
              "INSERT INTO {$wpdb->prefix}fluentform_forms (title, status, form_fields, has_payment, type, conditions, appearance_settings, created_at, updated_at)
               SELECT CONCAT(title, ' (Copy)'), status, form_fields, has_payment, type, conditions, appearance_settings, %s, %s
               FROM {$wpdb->prefix}fluentform_forms WHERE id = %d",
              $now, $now, ${fid}
            ));
            $newId = $wpdb->insert_id;
            $row = $wpdb->get_row($wpdb->prepare("SELECT id, title, status FROM {$wpdb->prefix}fluentform_forms WHERE id = %d", $newId), ARRAY_A);
            echo json_encode(['duplicated_from' => ${fid}, 'new' => $row, 'last_error' => $wpdb->last_error]);
          `;
          return ok(`Form duplicated:\n${runPhp(code)}`);
        }

        case "delete": {
          if (!fid) return err("form_id required");
          const code = `
            global $wpdb;
            $p = $wpdb->prefix;
            $deleted = [];
            $deleted['submission_meta']  = $wpdb->query("DELETE FROM {$p}fluentform_submission_meta WHERE response_id IN (SELECT id FROM {$p}fluentform_submissions WHERE form_id = ${fid})");
            $deleted['entry_details']    = $wpdb->query("DELETE FROM {$p}fluentform_entry_details WHERE form_id = ${fid}");
            $deleted['submissions']      = $wpdb->query("DELETE FROM {$p}fluentform_submissions WHERE form_id = ${fid}");
            $deleted['form_meta']        = $wpdb->query("DELETE FROM {$p}fluentform_form_meta WHERE form_id = ${fid}");
            $deleted['form_analytics']   = $wpdb->query("DELETE FROM {$p}fluentform_form_analytics WHERE form_id = ${fid}");
            $deleted['logs']             = $wpdb->query("DELETE FROM {$p}fluentform_logs WHERE parent_source_id = ${fid} AND source_type = 'submission_item'");
            $deleted['form']             = $wpdb->query("DELETE FROM {$p}fluentform_forms WHERE id = ${fid}");
            echo json_encode(['form_id' => ${fid}, 'rows_deleted' => $deleted, 'last_error' => $wpdb->last_error]);
          `;
          return ok(`Form ${fid} deleted:\n${runPhp(code)}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
