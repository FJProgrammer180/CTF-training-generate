<?php
/**
 * tools/test-auth.php - CLI test suite for the PHP auth layer.
 * ----------------------------------------------------------------------------
 *   php tools/test-auth.php
 *
 * Runs entirely against a temporary account store (CTF_AUTH_DATA_DIR) and a
 * simulated session, so it never touches real accounts or a web SAPI.
 * Exits 0 when everything passes, 1 otherwise.
 */

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "run me from the command line\n");
    exit(1);
}

// ── Fake a CLI session so auth.php's session helpers are testable ──────────

$tmp = sys_get_temp_dir() . '/ctf-auth-test-' . getmypid();
@mkdir($tmp, 0770, true);
putenv('CTF_AUTH_DATA_DIR=' . $tmp);
$_SESSION = [];

require __DIR__ . '/../auth.php';

$checks = 0;
$failures = 0;

function check(string $label, bool $cond, $extra = null): void
{
    global $checks, $failures;
    $checks++;
    if (!$cond) {
        $failures++;
        $extraStr = $extra === null ? '' : ' | ' . json_encode($extra);
        echo "  x {$label}{$extraStr}\n";
    }
}

// ── Validation ─────────────────────────────────────────────────────────────

check('accepts valid username', ctf_valid_username('analyst_01'));
check('rejects short username', !ctf_valid_username('ab'));
check('rejects uppercase username', !ctf_valid_username('Analyst'));
check('rejects username starting with symbol', !ctf_valid_username('_abc'));
check('rejects reserved guest name at validation layer is separate', ctf_valid_username('guest'));

// ── CSRF ───────────────────────────────────────────────────────────────────

$token = ctf_csrf_token();
check('csrf token issued', is_string($token) && strlen($token) === 32);
check('csrf accepts good token', ctf_csrf_check($token));
check('csrf rejects bad token', !ctf_csrf_check('deadbeef'));
check('csrf rejects empty token', !ctf_csrf_check(''));

// ── Register ───────────────────────────────────────────────────────────────

$r = ctf_attempt_register('alice', 'correct-horse', 'correct-horse');
check('register ok', $r[0] === true, $r);
check('register establishes session', ctf_current_user() === 'alice');
check('display equals username', ctf_current_display() === 'alice');
check('duplicate register rejected', ctf_attempt_register('alice', 'correct-horse', 'correct-horse')[0] === false);
check('register rejects guest name', ctf_attempt_register('guest', 'correct-horse', 'correct-horse')[0] === false);
check('register rejects short password', ctf_attempt_register('bob', 'short', 'short')[0] === false);
check('register rejects mismatched confirm', ctf_attempt_register('bob', 'correct-horse', 'other-horse')[0] === false);

// ── Stored hash format ─────────────────────────────────────────────────────

$store = ctf_read_users();
check('alice stored', isset($store['users']['alice']));
check('password stored as bcrypt hash',
    isset($store['users']['alice']['hash'])
    && preg_match('/^\$2[aby]\$\d\d\$/', $store['users']['alice']['hash']) === 1,
    $store['users']['alice']['hash'] ?? null);
check('raw password not stored',
    strpos(json_encode($store), 'correct-horse') === false);

// ── Login ──────────────────────────────────────────────────────────────────

ctf_logout();
$_SESSION = [];
check('logout clears user', ctf_current_user() === null);

$r = ctf_attempt_login('alice', 'wrong-password');
check('wrong password rejected', $r[0] === false, $r);
check('still signed out after failure', ctf_current_user() === null);

$r = ctf_attempt_login('alice', 'correct-horse');
check('correct password accepted', $r[0] === true, $r);
check('session user set', ctf_current_user() === 'alice');

$r = ctf_attempt_login('nobody', 'correct-horse');
check('unknown user rejected', $r[0] === false, $r);
check('unknown login writes no store entry', !isset(ctf_read_users()['users']['nobody']));

// ── Lockout after 5 failures ───────────────────────────────────────────────

ctf_logout();
$_SESSION = [];
for ($i = 0; $i < 5; $i++) {
    ctf_attempt_login('alice', 'bad-' . $i);
}
check('locked after 5 failures', ctf_locked());
check('locked login returns wait message',
    ctf_attempt_login('alice', 'correct-horse')[1] === 'too many attempts - wait 30 seconds');

// ── Per-account lockout (survives fresh sessions / cleared cookies) ────────

ctf_logout();
$_SESSION = [];
// clear the tier the section above left behind so we start clean
ctf_update_users(function (array $data) {
    $data['users']['alice']['fails'] = 0;
    $data['users']['alice']['locked_until'] = 0;
    return $data;
});
// five wrong passwords, each in its own fresh session (session counter reset)
for ($i = 0; $i < 5; $i++) {
    $_SESSION = ['csrf' => $token];
    ctf_attempt_login('alice', 'bad-acct-' . $i);
}
$_SESSION = ['csrf' => $token]; // fresh session: the session lock is NOT active
$r = ctf_attempt_login('alice', 'correct-horse');
check('account lock refuses even the correct password in a fresh session', $r[0] === false, $r);
check('account lock message carries a wait', strpos($r[1], 'too many attempts - wait ') === 0, $r);

ctf_update_users(function (array $data) {
    $data['users']['alice']['fails'] = 0;
    $data['users']['alice']['locked_until'] = 0;
    return $data;
});
$r = ctf_attempt_login('alice', 'correct-horse');
check('correct password accepted after the account lock clears', $r[0] === true, $r);
$store = ctf_read_users();
check('successful login resets the account counter',
    (int) ($store['users']['alice']['fails'] ?? -1) === 0
    && (int) ($store['users']['alice']['locked_until'] ?? -1) === 0);

// tiered backoff: 10th fail -> 5 min, 20th -> 1 hour
ctf_update_users(function (array $data) {
    $data['users']['alice']['fails'] = 9;
    $data['users']['alice']['locked_until'] = 0;
    return $data;
});
$_SESSION = ['csrf' => $token];
ctf_attempt_login('alice', 'nope-10');
$store = ctf_read_users();
$left10 = (int) ($store['users']['alice']['locked_until'] ?? 0) - time();
check('10th fail locks the account for ~5 minutes', $left10 >= 240 && $left10 <= 300, $left10);

ctf_update_users(function (array $data) {
    $data['users']['alice']['fails'] = 19;
    $data['users']['alice']['locked_until'] = 0;
    return $data;
});
$_SESSION = ['csrf' => $token];
ctf_attempt_login('alice', 'nope-20');
$store = ctf_read_users();
$left20 = (int) ($store['users']['alice']['locked_until'] ?? 0) - time();
check('20th fail locks the account for ~1 hour', $left20 >= 3540 && $left20 <= 3600, $left20);

// ── Guest session ──────────────────────────────────────────────────────────

ctf_logout();
$_SESSION = [];
ctf_establish_guest_session();
check('guest user is "guest"', ctf_current_user() === 'guest');
check('guest display is guest#xxxx',
    preg_match('/^guest#[0-9a-f]{4}$/', (string) ctf_current_display()) === 1,
    ctf_current_display());

// ── Store survives round-trip ──────────────────────────────────────────────

check('users file written', file_exists($tmp . '/users.json'));
$again = ctf_read_users();
check('both accounts persist', isset($again['users']['alice'], $again['users']['guest']));

// ── Report ─────────────────────────────────────────────────────────────────

echo "php auth checks run: {$checks}\n";
if ($failures > 0) {
    echo "FAILURES: {$failures}\n";
    exit(1);
}
echo "PHP AUTH TESTS PASSED ✓\n";

// Clean up the temporary store
@unlink($tmp . '/users.json');
@rmdir($tmp);
exit(0);
