<?php

if ($argc < 2) {
    echo json_encode(["error" => "missing_file"]);
    exit(1);
}

$file = $argv[1];
if (!is_file($file)) {
    echo json_encode(["error" => "file_not_found"]);
    exit(1);
}

$code = @file_get_contents($file);
if ($code === false) {
    echo json_encode(["error" => "read_failed"]);
    exit(1);
}

$tokens = token_get_all($code);
$count = count($tokens);
$functions = [];
$restRoutes = [];

for ($i = 0; $i < $count; $i++) {
  $tok = $tokens[$i];
  if (is_array($tok) && $tok[0] === T_STRING && strtolower($tok[1]) === "register_rest_route") {
    $call = extractFunctionCall($tokens, $count, $i);
    if ($call !== null) {
      $restRoutes[] = [
        "line" => (int) $tok[2],
        "call" => $call,
      ];
    }
  }

  if (!is_array($tok) || $tok[0] !== T_FUNCTION) {
    continue;
  }

    // Skip whitespace/comments after T_FUNCTION
    $j = $i + 1;
    while ($j < $count) {
        $t = $tokens[$j];
        if (is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) {
            $j++;
            continue;
        }
        break;
    }
    if ($j >= $count) {
        continue;
    }

    // Anonymous function: next meaningful token is '('
    if ($tokens[$j] === "(") {
        continue;
    }
    if (!is_array($tokens[$j]) || $tokens[$j][0] !== T_STRING) {
        continue;
    }

    $name = $tokens[$j][1];
    $startLine = (int) $tokens[$j][2];

    // Find function body start '{'
    $k = $j;
    while ($k < $count && $tokens[$k] !== "{") {
        $k++;
    }
    if ($k >= $count) {
        continue;
    }

    $depth = 0;
    $hasNonce = false;
    $hasCapability = false;
    $endLine = $startLine;

    for ($m = $k; $m < $count; $m++) {
        $t = $tokens[$m];
        if ($t === "{") {
            $depth++;
        } elseif ($t === "}") {
            $depth--;
            if ($depth === 0) {
                break;
            }
        } elseif (is_array($t)) {
            $tokenName = $t[0];
            $tokenValue = $t[1];
            $endLine = (int) $t[2];

            if ($tokenName === T_STRING) {
                if (in_array($tokenValue, ["check_ajax_referer", "wp_verify_nonce", "verify_nonce", "check_admin_referer"], true)) {
                    $hasNonce = true;
                }
                if (in_array($tokenValue, ["current_user_can", "user_can", "map_meta_cap"], true)) {
                    $hasCapability = true;
                }
            }
        }
    }

    $functions[$name] = [
        "name" => $name,
        "start_line" => $startLine,
        "end_line" => $endLine,
        "has_nonce" => $hasNonce,
        "has_capability" => $hasCapability,
    ];
}

echo json_encode([
    "file" => $file,
    "functions" => array_values($functions),
    "rest_routes" => $restRoutes,
], JSON_UNESCAPED_SLASHES);

function tokenText($token) {
    if (is_array($token)) return $token[1];
    return $token;
}

function extractFunctionCall($tokens, $count, $index) {
    $j = $index + 1;
    while ($j < $count) {
        $t = $tokens[$j];
        if (is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) {
            $j++;
            continue;
        }
        if ($t === "(") break;
        return null;
    }
    if ($j >= $count || $tokens[$j] !== "(") return null;

    $depth = 0;
    $parts = [];
    for ($k = $index; $k < $count; $k++) {
        $t = $tokens[$k];
        $text = tokenText($t);
        $parts[] = $text;
        if ($t === "(") {
            $depth++;
        } elseif ($t === ")") {
            $depth--;
            if ($depth === 0) {
                break;
            }
        }
    }
    return implode("", $parts);
}
