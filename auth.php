<?php
/**
 * auth.php - server-side account store and session helpers (PHP deploy path).
 * ----------------------------------------------------------------------------
 * Used by index.php when the academy is served by a PHP host. The static
 * deployments (file://, plain static hosting, Supabase Edge Function) never
 * load this file - they keep the local localStorage gate in login.js.
 *
 * Security measures in here:
 *   - bcrypt password hashes via password_hash() / password_verify()
 *   - session id regeneration on every sign-in (session fixation)
 *   - CSRF token issued per session and checked with hash_equals()
 *   - per-session failed-attempt lockout (5 tries -> 30 s lock)
 *   - per-account tiered lockout (5 fails -> 30 s, 10 -> 5 min, 20 -> 1 h)
 *     that survives cookie clearing - even the correct password is refused
 *     while the account is locked
 *   - HttpOnly + SameSite=Lax session cookie (Secure when served over https)
 *   - account store read-modify-written under ONE exclusive flock()
 *     (atomic - concurrent register/login cannot drop each other's update)
 *
 * Account data lives in data/users.json (git-ignored, deny-listed for web
 * access via data/.htaccess). Set the CTF_AUTH_DATA_DIR environment variable
 * to redirect it (used by tools/test-auth.php).
 */

/** Directory holding the account store. */
function ctf_data_dir(): string
{
    $override = getenv('CTF_AUTH_DATA_DIR');
    if (is_string($override) && $override !== '') {
        return $override;
    }
    return __DIR__ . '/data';
}

/** JSON file that holds all accounts. */
function ctf_users_file(): string
{
    return ctf_data_dir() . '/users.json';
}

/** Start the hardened session if it is not already active. */
function ctf_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
    session_name('ctf_academy_sess');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'secure'   => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/** Escape a string for safe HTML output. */
function ctf_e(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

// ── Account store (JSON + flock) ───────────────────────────────────────────

/** Read the account store; returns ['users' => [...]] on any failure. */
function ctf_read_users(): array
{
    $file = ctf_users_file();
    $dir = ctf_data_dir();
    if (!is_dir($dir)) {
        @mkdir($dir, 0770, true);
    }
    if (!file_exists($file)) {
        return ['users' => []];
    }
    $fh = @fopen($file, 'rb');
    if (!$fh) {
        return ['users' => []];
    }
    flock($fh, LOCK_SH);
    $raw = stream_get_contents($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    $data = json_decode((string) $raw, true);
    return (is_array($data) && isset($data['users']) && is_array($data['users']))
        ? $data
        : ['users' => []];
}

/**
 * Read-modify-write the account store under ONE exclusive lock.
 *
 * The mutator receives the decoded array (['users' => [...]]) and returns
 * the modified array. Reading and writing inside a single LOCK_EX closes
 * the race where two concurrent registers could overwrite each other
 * (lost update). When the mutator returns the array unchanged nothing is
 * written. Returns the final data on success, false when the file cannot
 * be opened, locked or written.
 */
function ctf_update_users(callable $mutator)
{
    $dir = ctf_data_dir();
    if (!is_dir($dir) && !@mkdir($dir, 0770, true)) {
        return false;
    }
    $file = ctf_users_file();
    $fh = @fopen($file, 'c+b');
    if (!$fh) {
        return false;
    }
    if (!flock($fh, LOCK_EX)) {
        fclose($fh);
        return false;
    }
    $raw = stream_get_contents($fh);
    $data = json_decode((string) $raw, true);
    if (!is_array($data) || !isset($data['users']) || !is_array($data['users'])) {
        $data = ['users' => []];
    }
    $before = $data;
    $data = $mutator($data);
    $ok = true;
    if (is_array($data) && $data !== $before) {
        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        if ($json !== false) {
            rewind($fh);
            // truncate after write: the new JSON may be shorter than the old file
            $ok = fwrite($fh, $json) !== false && ftruncate($fh, strlen($json));
        } else {
            $ok = false;
        }
    }
    fflush($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    return $ok ? $data : false;
}

// ── Validation ─────────────────────────────────────────────────────────────

/** Username rules: 3-20 chars, lowercase letters/digits/_/-, letter first. */
function ctf_valid_username(string $username): bool
{
    return (bool) preg_match('/^[a-z0-9][a-z0-9_-]{2,19}$/', $username);
}

/** Minimum password length for new accounts. */
function ctf_min_password_length(): int
{
    return 8;
}

// ── CSRF ───────────────────────────────────────────────────────────────────

/** Return (creating if needed) the CSRF token for this session. */
function ctf_csrf_token(): string
{
    if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(16));
    }
    return $_SESSION['csrf'];
}

/** Constant-time CSRF check for a submitted token. */
function ctf_csrf_check($token): bool
{
    return is_string($token)
        && !empty($_SESSION['csrf'])
        && is_string($_SESSION['csrf'])
        && hash_equals($_SESSION['csrf'], $token);
}

// ── Failed-attempt lockout (per session) ───────────────────────────────────

/** True while this session is locked out after repeated failures. */
function ctf_locked(): bool
{
    $attempts = isset($_SESSION['attempts']) && is_array($_SESSION['attempts'])
        ? $_SESSION['attempts']
        : ['n' => 0, 'until' => 0];
    return ((int) ($attempts['n'] ?? 0)) >= 5 && time() < ((int) ($attempts['until'] ?? 0));
}

/** Record one failed sign-in; locks the session for 30 s after the 5th. */
function ctf_fail_attempt(): void
{
    $n = (int) ($_SESSION['attempts']['n'] ?? 0) + 1;
    $_SESSION['attempts'] = [
        'n'     => $n,
        'until' => $n >= 5 ? time() + 30 : 0,
    ];
}

/** Clear the failure counter after a successful sign-in. */
function ctf_clear_attempts(): void
{
    $_SESSION['attempts'] = ['n' => 0, 'until' => 0];
}

// ── Per-account failed-attempt lockout ──────────────────────────────────────
//
// Unlike the session counter above, this lives in the account store, so
// clearing cookies (or logging out) does not reset it. Tiers: 5 fails ->
// 30 s, 10 -> 5 min, 20 -> 1 h. A successful sign-in resets the counter.

/** Seconds this account is still locked for; 0 when it is not locked. */
function ctf_account_lock_wait(array $account): int
{
    $until = (int) ($account['locked_until'] ?? 0);
    $now = time();
    return $until > $now ? $until - $now : 0;
}

/** Record one failed password attempt against an existing account (atomic). */
function ctf_record_account_fail(string $username): void
{
    ctf_update_users(function (array $data) use ($username) {
        if (!isset($data['users'][$username]) || !is_array($data['users'][$username])) {
            return $data; // unknown user: nothing to count (also avoids store spam)
        }
        $account = $data['users'][$username];
        $fails = (int) ($account['fails'] ?? 0) + 1;
        $account['fails'] = $fails;
        $account['locked_until'] = $fails >= 20 ? time() + 3600
            : ($fails >= 10 ? time() + 300
                : ($fails >= 5 ? time() + 30 : 0));
        $data['users'][$username] = $account;
        return $data;
    });
}

/** Reset an account's failure counter after a successful sign-in (atomic). */
function ctf_clear_account_fails(string $username): void
{
    ctf_update_users(function (array $data) use ($username) {
        if (!isset($data['users'][$username]) || !is_array($data['users'][$username])) {
            return $data;
        }
        $account = $data['users'][$username];
        if ((int) ($account['fails'] ?? 0) === 0 && (int) ($account['locked_until'] ?? 0) === 0) {
            return $data;
        }
        $account['fails'] = 0;
        $account['locked_until'] = 0;
        $data['users'][$username] = $account;
        return $data;
    });
}

// ── Session lifecycle ──────────────────────────────────────────────────────

/**
 * Promote the current session to an authenticated one.
 * Regenerates the session id first (session-fixation defence).
 *
 * @param string $user    Internal account name (progress namespace).
 * @param string $display Name shown in the UI (may carry a #suffix).
 */
function ctf_establish_session(string $user, string $display): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_regenerate_id(true);
    }
    $_SESSION['user'] = $user;
    $_SESSION['display'] = $display;
    ctf_clear_attempts();
}

/**
 * Create a fresh guest session: user "guest", display "guest#xxxx".
 *
 * Mirrors the JS gate's guest account: one bounded marker record named
 * "guest" is kept in the store (no hash - it can never be signed into).
 * The write is best-effort: guest entry must work even when data/ is
 * read-only, so a failed write never blocks the session.
 */
function ctf_establish_guest_session(): void
{
    // atomic, best-effort: guest entry must work even when data/ is read-only
    ctf_update_users(function (array $data) {
        if (isset($data['users']['guest'])) {
            return $data;
        }
        $data['users']['guest'] = [
            'guest'   => true,
            'created' => gmdate('c'),
        ];
        return $data;
    });
    $suffix = bin2hex(random_bytes(2));
    ctf_establish_session('guest', 'guest#' . $suffix);
}

/** Internal account name of the signed-in user, or null. */
function ctf_current_user(): ?string
{
    $user = $_SESSION['user'] ?? null;
    return (is_string($user) && $user !== '') ? $user : null;
}

/** Display name for the UI (chip), or null when signed out. */
function ctf_current_display(): ?string
{
    if (ctf_current_user() === null) {
        return null;
    }
    $display = $_SESSION['display'] ?? null;
    return (is_string($display) && $display !== '') ? $display : ctf_current_user();
}

/** Destroy the session completely (used by ?action=logout). */
function ctf_logout(): void
{
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires'  => time() - 42000,
            'path'     => $params['path'],
            'secure'   => $params['secure'],
            'httponly' => $params['httponly'],
            'samesite' => $params['samesite'],
        ]);
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_destroy();
    }
}

// ── Sign-in / register flows ───────────────────────────────────────────────

/**
 * Verify username + password and establish the session.
 *
 * @return array{0: bool, 1: string} [ok, error message]
 */
function ctf_attempt_login(string $username, string $password): array
{
    if (ctf_locked()) {
        return [false, 'too many attempts - wait 30 seconds'];
    }
    $username = strtolower(trim($username));
    $data = ctf_read_users();
    $account = $data['users'][$username] ?? null;
    if (!is_array($account)) {
        ctf_fail_attempt();
        return [false, 'wrong username or password'];
    }
    // per-account lock: refuses even the correct password while active
    $wait = ctf_account_lock_wait($account);
    if ($wait > 0) {
        return [false, 'too many attempts - wait ' . $wait . ' seconds'];
    }
    if (!isset($account['hash']) || !password_verify($password, (string) $account['hash'])) {
        ctf_fail_attempt();
        ctf_record_account_fail($username);
        return [false, 'wrong username or password'];
    }
    ctf_establish_session($username, $username);
    if ((int) ($account['fails'] ?? 0) !== 0 || (int) ($account['locked_until'] ?? 0) !== 0) {
        ctf_clear_account_fails($username);
    }
    return [true, ''];
}

/**
 * Create a new account (bcrypt) and sign in to it.
 *
 * @return array{0: bool, 1: string} [ok, error message]
 */
function ctf_attempt_register(string $username, string $password, string $confirm): array
{
    if (ctf_locked()) {
        return [false, 'too many attempts - wait 30 seconds'];
    }
    $username = strtolower(trim($username));
    if (!ctf_valid_username($username)) {
        return [false, 'username: 3-20 chars, letters, digits, _ or -'];
    }
    if ($username === 'guest') {
        return [false, "'guest' is reserved - use the guest button"];
    }
    if (strlen($password) < ctf_min_password_length()) {
        return [false, 'password: at least ' . ctf_min_password_length() . ' characters'];
    }
    if ($password !== $confirm) {
        return [false, 'passwords do not match'];
    }
    // Hash outside the store lock (bcrypt is deliberately slow), then do the
    // duplicate check + insert atomically so concurrent registers cannot
    // both pass the exists check or drop each other's write.
    $hash = password_hash($password, PASSWORD_DEFAULT);
    $duplicate = false;
    $created = false;
    $result = ctf_update_users(function (array $data) use ($username, $hash, &$duplicate, &$created) {
        if (isset($data['users'][$username])) {
            $duplicate = true;
            return $data;
        }
        $data['users'][$username] = [
            'hash'    => $hash,
            'guest'   => false,
            'created' => gmdate('c'),
        ];
        $created = true;
        return $data;
    });
    if ($duplicate) {
        ctf_fail_attempt();
        return [false, 'username already taken'];
    }
    if ($result === false || !$created) {
        return [false, 'could not write the account store (data/ must be writable)'];
    }
    ctf_establish_session($username, $username);
    return [true, ''];
}
