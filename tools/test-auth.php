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

// ── Lockout after 5 failures ───────────────────────────────────────────────

ctf_logout();
$_SESSION = [];
for ($i = 0; $i < 5; $i++) {
    ctf_attempt_login('alice', 'bad-' . $i);
}
check('locked after 5 failures', ctf_locked());
check('locked login returns wait message',
    ctf_attempt_login('alice', 'correct-horse')[1] === 'too many attempts - wait 30 seconds');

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
