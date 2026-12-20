<?php
/**
 * index.php - PHP entry point: server-side login gate for the academy.
 * ----------------------------------------------------------------------------
 * Deploy this file (plus the whole repository) to any PHP 7.4+ host and open
 * index.php. Signed-out visitors get the server-rendered sign-in card
 * (login / register / one-click guest, CSRF-protected). Signed-in visitors
 * get the normal SPA with the session display name injected into the topbar
 * chip and window.__CTF_PHP__ handed to login.js.
 *
 * Static deployments (file://, plain static hosts, the Supabase Edge
 * Function) never run this file - they keep using index.html with the
 * localStorage gate from login.js.
 */
require __DIR__ . '/auth.php';

ctf_session_start();

/** Redirect back to this script (PRG pattern) and stop. */
function ctf_redirect_here(): void
{
    $uri = $_SERVER['REQUEST_URI'] ?? '/';
    $path = parse_url($uri, PHP_URL_PATH);
    header('Location: ' . (is_string($path) && $path !== '' ? $path : '/'), true, 303);
    exit;
}

$flash = null;

// ── Actions ────────────────────────────────────────────────────────────────

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $action = (string) ($_POST['action'] ?? '');
    $csrf = $_POST['csrf'] ?? null;

    if (!ctf_csrf_check($csrf)) {
        $flash = 'your session expired - please try again';
    } elseif ($action === 'login') {
        $result = ctf_attempt_login(
            (string) ($_POST['username'] ?? ''),
            (string) ($_POST['password'] ?? '')
        );
        if ($result[0]) {
            ctf_redirect_here();
        }
        $flash = $result[1];
    } elseif ($action === 'register') {
        $result = ctf_attempt_register(
            (string) ($_POST['username'] ?? ''),
            (string) ($_POST['password'] ?? ''),
            (string) ($_POST['confirm'] ?? '')
        );
        if ($result[0]) {
            ctf_redirect_here();
        }
        $flash = $result[1];
    } elseif ($action === 'guest') {
        ctf_establish_guest_session();
        ctf_redirect_here();
    } else {
        $flash = 'unknown action';
    }
} elseif (($_GET['action'] ?? '') === 'logout') {
    // CSRF-protected: a forged link without this session's token is a no-op
    if (ctf_csrf_check($_GET['csrf'] ?? null)) {
        ctf_logout();
    }
    ctf_redirect_here();
}

// ── Signed in: serve the SPA with the session display name ────────────────

$user = ctf_current_user();

if ($user !== null) {
    $display = (string) ctf_current_display();
    $template = @file_get_contents(__DIR__ . '/index.html');
    if ($template === false) {
        http_response_code(500);
        exit('index.html not found next to index.php');
    }

    // 1) topbar chip: show the session display name and un-hide the chip
    $template = str_replace(
        '<span class="mono" id="who-am-i">-</span>',
        '<span class="mono" id="who-am-i">' . ctf_e($display) . '</span>',
        $template
    );
    $template = str_replace('id="topbar-user" hidden', 'id="topbar-user"', $template);

    // 2) hand the server session to login.js (namespace + logout endpoint)
    $boot = '<script>window.__CTF_PHP__ = ' . json_encode(
        [
            'name'      => $user,
            'display'   => $display,
            'logoutUrl' => 'index.php?action=logout&csrf=' . rawurlencode(ctf_csrf_token()),
        ],
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
    ) . ';</script>';
    $template = str_replace(
        '<script src="assets/js/login.js"></script>',
        $boot . "\n" . '<script src="assets/js/login.js"></script>',
        $template
    );

    header('Content-Type: text/html; charset=utf-8');
    echo $template;
    exit;
}

// ── Signed out: server-rendered sign-in card ───────────────────────────────

$csrf = ctf_csrf_token();
?>
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CTF Analyst Academy - sign in</title>
<link rel="stylesheet" href="assets/css/style.css">
</head>
<body>
<div class="auth-screen" role="main">
  <div class="auth-card">
    <div class="auth-brand">
      <div class="brand-mark mono">CTF//</div>
      <div class="brand-name">ANALYST ACADEMY</div>
    </div>
    <p class="auth-sub mono">server session - progress stays separate per account</p>

    <?php if ($flash !== null && $flash !== ''): ?>
      <p class="auth-error" role="alert"><?php echo ctf_e($flash); ?></p>
    <?php endif; ?>

    <form method="post" action="" autocomplete="on">
      <input type="hidden" name="action" value="login">
      <input type="hidden" name="csrf" value="<?php echo ctf_e($csrf); ?>">
      <div class="auth-field">
        <label class="field-label" for="login-user">username</label>
        <input id="login-user" class="input mono" type="text" name="username"
               required maxlength="20" autocomplete="username"
               value="<?php echo ctf_e((string) ($_POST['username'] ?? '')); ?>">
      </div>
      <div class="auth-field">
        <label class="field-label" for="login-pass">password</label>
        <input id="login-pass" class="input mono" type="password" name="password"
               required maxlength="64" autocomplete="current-password">
      </div>
      <div class="auth-actions">
        <button class="btn primary" type="submit">LOGIN</button>
      </div>
    </form>

    <div class="auth-or mono">- create an account -</div>

    <form method="post" action="">
      <input type="hidden" name="action" value="register">
      <input type="hidden" name="csrf" value="<?php echo ctf_e($csrf); ?>">
      <div class="auth-field">
        <label class="field-label" for="reg-user">username</label>
        <input id="reg-user" class="input mono" type="text" name="username"
               required maxlength="20" pattern="[a-z0-9][a-z0-9_-]{2,19}"
               title="3-20 chars, lowercase letters, digits, _ or -">
      </div>
      <div class="auth-field">
        <label class="field-label" for="reg-pass">password (min 8)</label>
        <input id="reg-pass" class="input mono" type="password" name="password"
               required minlength="8" maxlength="64" autocomplete="new-password">
      </div>
      <div class="auth-field">
        <label class="field-label" for="reg-confirm">confirm password</label>
        <input id="reg-confirm" class="input mono" type="password" name="confirm"
               required minlength="8" maxlength="64" autocomplete="new-password">
      </div>
      <div class="auth-actions">
        <button class="btn" type="submit">CREATE ACCOUNT</button>
      </div>
    </form>

    <div class="auth-or mono">- or -</div>

    <form method="post" action="">
      <input type="hidden" name="action" value="guest">
      <input type="hidden" name="csrf" value="<?php echo ctf_e($csrf); ?>">
      <button class="btn primary big auth-guest" type="submit">CONTINUE AS GUEST</button>
    </form>

    <p class="auth-note">
      Passwords are stored as bcrypt hashes in data/users.json. The guest
      session shows up as guest#xxxx in the topbar. Nothing leaves this server.
    </p>
  </div>
</div>
</body>
</html>
