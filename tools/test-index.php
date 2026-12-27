<?php
/**
 * tools/test-index.php - integration tests for index.php (the PHP gate).
 * ------------------------------------------------------------------------------
 *   php tools/test-index.php            run every scenario (spawns children)
 *   php tools/test-index.php --one NAME run a single scenario (child mode)
 *
 * Each scenario drives index.php as a real request would: REQUEST_METHOD,
 * $_POST/$_GET and a live session are set up, index.php is included, and all
 * assertions run in a shutdown function (index.php's success paths call exit
 * after the PRG redirect, so the reporter must survive that).
 *
 * Runs against temporary directories only (never data/users.json) and never
 * touches a web SAPI. Exits 0 when everything passes, 1 otherwise.
 */

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "run me from the command line\n");
    exit(1);
}

const CTF_INDEX_SCENARIOS = [
    'gate',        // signed-out: server-rendered sign-in card
    'csrf-bad',    // POST with a stale token -> flash, nothing written
    'register-ok', // PRG redirect + session + bcrypt store write
    'register-dup',// existing username -> flash, no session
    'login-ok',    // correct credentials -> PRG + session
    'login-bad',   // wrong password -> flash + attempt counter
    'guest-ok',    // one-click guest -> guest#xxxx session + store marker
    'spa-in',      // signed-in: chip name, __CTF_PHP__ boot, escaped output
    'logout',      // ?action=logout&csrf=... -> session destroyed + PRG
    'logout-bad-csrf', // forged logout link -> session survives + PRG
];

/** Success paths end in ctf_redirect_here() -> exit, so the reporter must be
 *  registered before index.php runs. Everything is reported as one JSON line. */
function ctf_idx_run(string $sc): void
{
    $base = sys_get_temp_dir() . '/ctf-idx-' . getmypid() . '-' . $sc;
    $dataDir = $base . '/data';
    $sessDir = $base . '/sess';
    @mkdir($dataDir, 0770, true);
    @mkdir($sessDir, 0770, true);
    putenv('CTF_AUTH_DATA_DIR=' . $dataDir);

    $preErrors = [];
    $expectExit = in_array($sc, ['register-ok', 'login-ok', 'guest-ok', 'logout', 'logout-bad-csrf'], true);

    // ── Request + session setup (as a browser would have it) ────────────────
    $_SERVER['REQUEST_METHOD'] = 'GET';
    $_SERVER['REQUEST_URI'] = '/index.php';
    $_GET = [];
    $_POST = [];

    session_save_path($sessDir);
    session_name('ctf_academy_sess');
    session_start();
    $csrf = bin2hex(random_bytes(16));
    $_SESSION['csrf'] = $csrf;

    $seedStore = null;

    switch ($sc) {
        case 'gate':
            break;

        case 'csrf-bad':
            $_SERVER['REQUEST_METHOD'] = 'POST';
            $_POST = [
                'action' => 'register', 'csrf' => 'deadbeef',
                'username' => 'carol', 'password' => 'secret12', 'confirm' => 'secret12',
            ];
            break;

        case 'register-ok':
            $_SERVER['REQUEST_METHOD'] = 'POST';
            $_POST = [
                'action' => 'register', 'csrf' => $csrf,
                'username' => 'alice', 'password' => 'correct-horse', 'confirm' => 'correct-horse',
            ];
            break;

        case 'register-dup':
            $seedStore = ['carol' => [
                'hash' => password_hash('secret12', PASSWORD_DEFAULT),
                'guest' => false, 'created' => gmdate('c'),
            ]];
            $_SERVER['REQUEST_METHOD'] = 'POST';
            $_POST = [
                'action' => 'register', 'csrf' => $csrf,
                'username' => 'carol', 'password' => 'secret12', 'confirm' => 'secret12',
            ];
            break;

        case 'login-ok':
            $seedStore = ['alice' => [
                'hash' => password_hash('correct-horse', PASSWORD_DEFAULT),
                'guest' => false, 'created' => gmdate('c'),
            ]];
            $_SERVER['REQUEST_METHOD'] = 'POST';
            $_POST = [
                'action' => 'login', 'csrf' => $csrf,
                'username' => 'alice', 'password' => 'correct-horse',
            ];
            break;

        case 'login-bad':
            $seedStore = ['alice' => [
                'hash' => password_hash('correct-horse', PASSWORD_DEFAULT),
                'guest' => false, 'created' => gmdate('c'),
            ]];
            $_SERVER['REQUEST_METHOD'] = 'POST';
            $_POST = [
                'action' => 'login', 'csrf' => $csrf,
                'username' => 'alice', 'password' => 'wrong-password',
            ];
            break;

        case 'guest-ok':
            $_SERVER['REQUEST_METHOD'] = 'POST';
            $_POST = ['action' => 'guest', 'csrf' => $csrf];
            break;

        case 'spa-in':
            // display carries markup to prove output escaping end-to-end
            $_SESSION['user'] = 'alice';
            $_SESSION['display'] = 'a<b>&"c\'';
            break;

        case 'logout':
            $_SESSION['user'] = 'alice';
            $_SESSION['display'] = 'alice';
            $_GET = ['action' => 'logout', 'csrf' => $csrf];
            break;

        case 'logout-bad-csrf':
            $_SESSION['user'] = 'alice';
            $_SESSION['display'] = 'alice';
            $_GET = ['action' => 'logout', 'csrf' => 'deadbeef'];
            break;

        default:
            fwrite(STDERR, "unknown scenario: {$sc}\n");
            exit(2);
    }

    if ($seedStore !== null) {
        $ok = @file_put_contents(
            $dataDir . '/users.json',
            json_encode(['users' => $seedStore], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)
        );
        if ($ok === false) {
            $preErrors[] = 'could not pre-seed the account store';
        }
    }

    // ── Reporter (survives index.php's exit) ────────────────────────────────
    register_shutdown_function(function () use ($sc, $expectExit, $csrf, $dataDir, $base, $preErrors) {
        $out = '';
        if (ob_get_level() > 0) {
            $out = (string) ob_get_clean();
        }
        $errs = $preErrors;
        $fail = function (string $msg) use (&$errs) {
            $errs[] = $msg;
        };

        // No PHP diagnostics on any path, whatever the scenario.
        if (preg_match('/\b(Warning|Fatal error|Parse error|Notice|Deprecated):/', $out, $m)) {
            $fail('php diagnostic in output: ' . $m[0]);
        }

        $code = http_response_code();
        $sessionUser = $_SESSION['user'] ?? null;
        $storeRaw = @file_get_contents($dataDir . '/users.json');
        $store = $storeRaw !== false ? (json_decode($storeRaw, true) ?: ['users' => []]) : ['users' => []];

        if ($expectExit) {
            // PRG: nothing rendered, 303 back to this script.
            if ($out !== '') {
                $fail('expected empty body before redirect, got ' . strlen($out) . ' bytes');
            }
            if ($code !== 303) {
                $fail('expected 303 redirect, got ' . var_export($code, true));
            }
        }

        switch ($sc) {
            case 'gate':
                foreach (['auth-card', 'CONTINUE AS GUEST', 'value="login"', 'value="register"'] as $needle) {
                    if (strpos($out, $needle) === false) {
                        $fail("gate is missing \"{$needle}\"");
                    }
                }
                if (!preg_match('/name="csrf" value="[0-9a-f]{32}"/', $out)) {
                    $fail('gate has no 32-hex csrf token');
                }
                if (strpos($out, $csrf) === false) {
                    $fail('gate csrf does not come from the live session');
                }
                if (strpos($out, '__CTF_PHP__') !== false) {
                    $fail('signed-out gate must not expose __CTF_PHP__');
                }
                if (!in_array($code, [false, 200], true)) {
                    $fail('unexpected status on gate: ' . var_export($code, true));
                }
                break;

            case 'csrf-bad':
                if (strpos($out, 'your session expired - please try again') === false) {
                    $fail('stale csrf flash missing');
                }
                if ($sessionUser !== null) {
                    $fail('stale csrf must not sign anyone in');
                }
                if ($storeRaw !== false) {
                    $fail('stale csrf must not write the store');
                }
                break;

            case 'register-ok':
                if ($sessionUser !== 'alice') {
                    $fail('register did not establish the session');
                }
                if (!isset($store['users']['alice']['hash'])
                    || preg_match('/^\$2[aby]\$\d\d\$/', $store['users']['alice']['hash']) !== 1) {
                    $fail('alice not stored as a bcrypt hash');
                }
                if ($storeRaw !== false && strpos($storeRaw, 'correct-horse') !== false) {
                    $fail('raw password leaked into the store');
                }
                break;

            case 'register-dup':
                if (strpos($out, 'username already taken') === false) {
                    $fail('duplicate flash missing');
                }
                if ($sessionUser !== null) {
                    $fail('duplicate register must not sign anyone in');
                }
                break;

            case 'login-ok':
                if ($sessionUser !== 'alice') {
                    $fail('login did not establish the session');
                }
                break;

            case 'login-bad':
                if (strpos($out, 'wrong username or password') === false) {
                    $fail('bad-password flash missing');
                }
                if ($sessionUser !== null) {
                    $fail('failed login must not sign anyone in');
                }
                if ((int) ($_SESSION['attempts']['n'] ?? 0) !== 1) {
                    $fail('failed login must bump the attempt counter');
                }
                break;

            case 'guest-ok':
                if ($sessionUser !== 'guest') {
                    $fail('guest session user is not "guest"');
                }
                if (preg_match('/^guest#[0-9a-f]{4}$/', (string) ($_SESSION['display'] ?? '')) !== 1) {
                    $fail('guest display is not guest#xxxx: ' . json_encode($_SESSION['display'] ?? null));
                }
                if (!isset($store['users']['guest']['guest']) || $store['users']['guest']['guest'] !== true) {
                    $fail('guest marker record missing from the store');
                }
                break;

            case 'spa-in':
                if (strpos($out, 'id="who-am-i">a&lt;b&gt;&amp;&quot;c&#039;<') === false) {
                    $fail('chip does not carry the escaped display name');
                }
                if (strpos($out, 'a<b>') !== false) {
                    $fail('raw markup leaked into the page (XSS)');
                }
                if (strpos($out, 'id="topbar-user" hidden') !== false) {
                    $fail('topbar chip still hidden for a signed-in session');
                }
                if (strpos($out, 'id="topbar-user"') === false) {
                    $fail('topbar chip missing entirely');
                }
                foreach (['__CTF_PHP__', '"name":"alice"', 'action=logout\\u0026csrf=',
                           '<script src="assets/js/login.js"></script>'] as $needle) {
                    if (strpos($out, $needle) === false) {
                        $fail("SPA response is missing \"{$needle}\"");
                    }
                }
                $bootAt = strpos($out, '__CTF_PHP__');
                $jsAt = strpos($out, 'assets/js/login.js');
                if ($bootAt !== false && $jsAt !== false && $bootAt > $jsAt) {
                    $fail('__CTF_PHP__ boot must be injected before login.js');
                }
                break;

            case 'logout':
                if ($sessionUser !== null) {
                    $fail('logout left a user in the session');
                }
                break;

            case 'logout-bad-csrf':
                if ($sessionUser !== 'alice') {
                    $fail('logout without a valid csrf must not destroy the session');
                }
                break;
        }

        ctf_idx_rrmdir($base);

        echo json_encode([
            'scenario' => $sc,
            'ok' => $errs === [],
            'errors' => $errs,
            'out_len' => strlen($out),
        ]) . "\n";
    });

    ob_start(); // capture everything index.php renders
    require __DIR__ . '/../index.php';
    // Signed-out paths return here; success paths already exited.
}

/** Best-effort recursive delete of a scenario's temp directory. */
function ctf_idx_rrmdir(string $dir): void
{
    $items = @scandir($dir);
    if ($items === false) {
        return;
    }
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . '/' . $item;
        if (is_dir($path)) {
            ctf_idx_rrmdir($path);
        } else {
            @unlink($path);
        }
    }
    @rmdir($dir);
}

// ── Child mode: run one scenario and print its JSON report ──────────────────

$arg = isset($argv[1]) ? (string) $argv[1] : '';
$scenario = '';
if ($arg === '--one') {
    $scenario = (string) ($argv[2] ?? '');
} elseif ($arg !== '' && in_array($arg, CTF_INDEX_SCENARIOS, true)) {
    $scenario = $arg;
}
if ($scenario !== '') {
    if (!in_array($scenario, CTF_INDEX_SCENARIOS, true)) {
        fwrite(STDERR, "unknown scenario: {$scenario}\n");
        exit(2);
    }
    ctf_idx_run($scenario);
    exit(0);
}

// ── Parent mode: run every scenario in its own process ──────────────────────

$failed = 0;
$noReport = 0;
foreach (CTF_INDEX_SCENARIOS as $sc) {
    $pipes = [];
    $p = proc_open(
        [PHP_BINARY, __FILE__, '--one', $sc],
        [1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
        $pipes
    );
    if (!is_resource($p)) {
        echo "  x {$sc}: could not spawn child process\n";
        $failed++;
        $noReport++;
        continue;
    }
    $stdout = (string) stream_get_contents($pipes[1]);
    $stderr = (string) stream_get_contents($pipes[2]);
    $exitCode = proc_close($p);

    $line = '';
    foreach (explode("\n", $stdout) as $candidate) {
        if (trim($candidate) !== '') {
            $line = trim($candidate);
        }
    }
    $report = json_decode($line, true);

    if (!is_array($report)) {
        echo "  x {$sc}: no report (exit {$exitCode})" . ($stderr !== '' ? ' | ' . trim($stderr) : '') . "\n";
        $failed++;
        $noReport++;
    } elseif (!empty($report['ok'])) {
        echo "  + {$sc}\n";
    } else {
        echo "  x {$sc}\n";
        foreach ($report['errors'] as $err) {
            echo "      - {$err}\n";
        }
        $failed++;
    }
}

if ($noReport === count(CTF_INDEX_SCENARIOS)) {
    echo "hint: child processes did not run - this PHP build cannot spawn proc_open children.\n";
    echo "      run the scenarios one by one instead: php tools/test-index.php --one gate, ... --one logout\n";
}

echo 'index scenarios run: ' . count(CTF_INDEX_SCENARIOS) . "\n";
if ($failed > 0) {
    echo "FAILURES: {$failed}\n";
    exit(1);
}
echo "PHP INDEX TESTS PASSED ✓\n";
exit(0);
