/* ============================================================================
 * vfs.js - the simulated Linux terminal used by the Linux and CASE-003 labs
 * ----------------------------------------------------------------------------
 * A read-only, in-memory filesystem image with a small set of classic commands.
 * `sudo` works inside the simulation only: it never touches the real machine and
 * never asks for a real password.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});

  // ── Node Helpers ──────────────────────────────────────────────────────────

  /**
   * Check whether a filesystem node is a directory.
   * @param {Object|null} node - A normalized VFS node.
   * @returns {boolean} `true` if the node is a directory.
   */
  function isDir(node) {
    return !!node && !!node.dir;
  }

  /**
   * Build a human-readable Unix-style mode string (e.g. "drwxr-xr-x").
   * @param {Object} node - A normalized VFS node.
   * @returns {string} 10-character mode string.
   */
  function modeString(node) {
    var defaultMode = isDir(node) ? "-rwxr-xr-x" : "-rw-r--r--";
    var mode = normMode(node.mode, defaultMode);

    if (isDir(node)) {
      return "d" + mode.slice(1);
    }
    return mode;
  }

  // ── Tree Normalising ─────────────────────────────────────────────────────
  /* Two shapes exist in this project and both are accepted:
   *   curated (data/vfs.js)  dir  -> { "/": { perm, owner, group, mtime }, <child>: {...} }
   *                          file -> { "$": "text", perm, owner, group, mtime }
   *   canonical (generator)  dir  -> { dir:true, name, owner, group, mode:"0755", children:{} }
   *                          file -> { name, owner, group, mode:"0644", content:"text" }
   * Everything is folded into the canonical shape with a symbolic mode string,
   * because `readable()` and `longLine()` reason about rwx triples.
   */

  /**
   * Convert a 3–4 digit octal permission string (e.g. "0755") to a symbolic
   * mode string (e.g. "-rwxr-xr-x").
   * @param {string|number} digits - Octal digits, optionally zero-prefixed.
   * @returns {string} 10-character symbolic mode string with leading "-".
   */
  function octalToSymbolic(digits) {
    var stripped = String(digits).replace(/^0+/, "") || "0";

    /* Pad to at least 3 digits */
    while (stripped.length < 3) {
      stripped = "0" + stripped;
    }

    /* Only use the last 3 digits (user / group / other) */
    var lastThreeDigits = stripped.slice(-3);

    var symbolic = "";
    for (var position = 0; position < 3; position++) {
      var octalDigit = parseInt(lastThreeDigits.charAt(position), 8) || 0;
      var readBit    = 4; // binary 100
      var writeBit   = 2; // binary 010
      var executeBit = 1; // binary 001
      symbolic += (octalDigit & readBit    ? "r" : "-")
                + (octalDigit & writeBit   ? "w" : "-")
                + (octalDigit & executeBit ? "x" : "-");
    }

    return "-" + symbolic;
  }

  /**
   * Normalise a raw mode value into a symbolic string.
   * Handles `undefined`, octal strings like "0644", and already-symbolic strings.
   * @param {string|number|undefined|null} value    - Raw mode from the tree.
   * @param {string}                       fallback - Default if `value` is empty.
   * @returns {string} 10-character symbolic mode string.
   */
  function normMode(value, fallback) {
    var modeStr =
      value === undefined || value === null ? "" : String(value).trim();

    if (!modeStr) {
      return fallback || "-rw-r--r--";
    }

    /* Matches octal strings: "755", "0755", "0644", etc. */
    if (/^0?[0-7]{3,4}$/.test(modeStr)) {
      return octalToSymbolic(modeStr);
    }

    return modeStr;
  }

  /**
   * Recursively normalise a raw VFS tree node (curated *or* canonical shape)
   * into the canonical internal representation.
   * @param {Object}          raw  - A raw tree node from either format.
   * @param {string|undefined} name - Name to assign to this node.
   * @returns {Object|null} Canonical node, or `null` if `raw` is invalid.
   */
  function normalizeTree(raw, name) {
    if (!raw || typeof raw !== "object") {
      return null;
    }

    /* The "/" key carries directory-level metadata in the curated format */
    var meta =
      raw["/"] && typeof raw["/"] === "object" ? raw["/"] : {};

    // ── Detect file nodes ──────────────────────────────────────────────────
    var isFileNode =
      raw["$"] !== undefined ||
      (raw.content !== undefined && !raw.children);

    if (isFileNode) {
      var content = raw["$"] !== undefined ? raw["$"] : raw.content;

      return {
        name:     name || raw.name || "file",
        owner:    raw.owner || meta.owner || "root",
        group:    raw.group || meta.group || "root",
        mode:     normMode(
                    raw.mode || raw.perm || meta.mode || meta.perm,
                    "-rw-r--r--"
                  ),
        mtime:    raw.mtime || meta.mtime || "",
        fileType: raw.fileType || "",
        content:  content === undefined || content === null
                    ? ""
                    : String(content)
      };
    }

    // ── Build directory node ───────────────────────────────────────────────
    var childSource =
      raw.children && typeof raw.children === "object"
        ? raw.children
        : raw;

    var children = {};
    Object.keys(childSource).forEach(function (key) {
      /* Skip metadata keys that are not real children */
      if (key === "/" || key === "children") {
        return;
      }
      var childNode = normalizeTree(childSource[key], key);
      if (childNode) {
        children[key] = childNode;
      }
    });

    return {
      dir:      true,
      name:     name === undefined || name === "" ? "/" : name,
      owner:    raw.owner || meta.owner || "root",
      group:    raw.group || meta.group || "root",
      mode:     normMode(
                  raw.mode || raw.perm || meta.mode || meta.perm,
                  "-rwxr-xr-x"
                ),
      mtime:    raw.mtime || meta.mtime || "",
      children: children
    };
  }

  // ── Environment Construction ──────────────────────────────────────────────

  /**
   * Build a fresh environment object from a lab view descriptor.
   * The environment holds the VFS tree, working directory, user identity,
   * command history, and runtime counters.
   * @param {Object} [view] - Lab view with optional tree, user, groups, sudo, etc.
   * @returns {Object} A new environment ready for `CTF.execLine`.
   */
  function makeEnv(view) {
    view = view || {};

    // a view may carry its own tree (procedural practice labs) instead of the curated image
    var rawTree = view.tree || CTF.VFS || {};

    // the curated image is wrapped: CTF.VFS === { "/": <root node> }
    while (
      rawTree &&
      !rawTree.dir &&
      rawTree["$"] === undefined &&
      Object.keys(rawTree).length === 1 &&
      rawTree["/"]
    ) {
      rawTree = rawTree["/"];
    }

    var tree = normalizeTree(rawTree, "/") || {
      dir: true,
      name: "/",
      owner: "root",
      group: "root",
      mode: "-rwxr-xr-x",
      children: {}
    };

    var user = view.user || "analyst";

    var env = {
      tree:        tree,
      cwd:         "/",
      user:        user,
      groups:      (view.groups || [user]).slice(),
      // `sudo: true` (curated views) or `sudo: ["analyst"]` (generated views)
      sudoers:     Array.isArray(view.sudo)
                     ? view.sudo.slice()
                     : (view.sudo ? [user] : []),
      hintPath:    view.hintPath || null,
      pattern:     view.pattern || null,
      history:     [],
      lastPath:    null,
      lastPattern: null,
      lastCommand: null,
      commandsRun: 0,
      sudoUsed:    0,
      hiddenShown: false,
      startedAt:   new Date().toISOString()
    };

    var startPath = resolvePath(env, view.start || view.cwd || "/");
    env.cwd = lookup(env, startPath) ? startPath : "/";

    return env;
  }

  // ── Path Resolution & Lookup ──────────────────────────────────────────────

  /**
   * Resolve a user-typed path (possibly relative, with `~` or `..`) to an
   * absolute canonical path string.
   * @param {Object} env   - Current environment.
   * @param {string} input - Raw path typed by the user.
   * @returns {string} Absolute path (e.g. "/home/analyst/notes").
   */
  function resolvePath(env, input) {
    if (!input) {
      return env.cwd;
    }

    var expanded = String(input).replace(/^~/, "/home/" + env.user);

    var parts;
    if (expanded.charAt(0) === "/") {
      parts = expanded.split("/");
    } else {
      parts = (env.cwd + "/" + expanded).split("/");
    }

    var stack = [];
    parts.forEach(function (segment) {
      if (!segment || segment === ".") {
        return;
      }
      if (segment === "..") {
        stack.pop();
        return;
      }
      stack.push(segment);
    });

    return "/" + stack.join("/");
  }

  /**
   * Walk the normalised tree to find the node at the given absolute path.
   * @param {Object} env  - Current environment (provides the root tree).
   * @param {string} path - Absolute path to look up.
   * @returns {Object|null} The VFS node, or `null` if not found.
   */
  function lookup(env, path) {
    var segments = path.split("/").filter(Boolean);
    var node = env.tree;

    for (var index = 0; index < segments.length; index++) {
      if (!isDir(node)) {
        return null;
      }
      node = node.children[segments[index]];
      if (!node) {
        return null;
      }
    }

    return node;
  }

  /**
   * Determine whether the current user can read a node, respecting Unix
   * owner / group / other permission bits.
   * @param {Object}  env  - Current environment (provides user and groups).
   * @param {Object}  node - The VFS node to check.
   * @param {boolean} sudo - If `true`, always grants access.
   * @returns {boolean} `true` if the user may read this node.
   */
  function readable(env, node, sudo) {
    if (sudo) {
      return true;
    }

    /* Strip the leading file-type character, leaving 9 permission chars */
    var permChars = String(node.mode).slice(1);

    /* Determine which rwx triple applies: owner (0), group (3), other (6) */
    var tripleOffset = -1;
    if (node.owner === env.user) {
      tripleOffset = 0;  // owner triple
    } else if ((env.groups || []).indexOf(node.group) >= 0) {
      tripleOffset = 3;  // group triple
    } else {
      tripleOffset = 6;  // other triple
    }

    return permChars.charAt(tripleOffset) === "r";
  }

  // ── Tree Traversal ────────────────────────────────────────────────────────

  /**
   * Recursively collect all nodes under `node` into a flat array.
   * @param {Object}   node - Starting node.
   * @param {string}   path - Absolute path of this node.
   * @param {Object[]} out  - Accumulator array of `{ path, node }` entries.
   * @returns {Object[]} The same `out` array, now populated.
   */
  function walk(node, path, out) {
    out.push({ path: path, node: node });

    if (isDir(node)) {
      Object.keys(node.children).forEach(function (childName) {
        var childPath =
          path === "/" ? "/" + childName : path + "/" + childName;
        walk(node.children[childName], childPath, out);
      });
    }

    return out;
  }

  /**
   * Return every node in the VFS as a flat array of `{ path, node }`.
   * Excludes the root entry itself (empty path).
   * @param {Object} env - Current environment.
   * @returns {Object[]} Array of `{ path, node }` objects.
   */
  function allNodes(env) {
    return walk(env.tree, "", []).filter(function (entry) {
      return entry.path;
    });
  }

  // ── Command Implementations ───────────────────────────────────────────────

  /**
   * `help` — Display the list of available simulated commands.
   * @param {Object} env - Current environment.
   * @returns {string} Multi-line help text.
   */
  function cmdHelp(env) {
    return [
      "available commands (all simulated, offline):",
      "  help                      this list",
      "  pwd                       print working directory",
      "  whoami                    current lab user",
      "  id                        user and group membership",
      "  ls [-a] [-l] [path]       list directory contents",
      "  cd <path>                 change directory (.. and ~ supported)",
      "  cat <file>                print a file",
      "  head|tail [-n N] <file>   first / last lines of a file",
      "  grep [-i] <pattern> <path>   recursive search, prints path:line:text",
      "  find <name-pattern>       search the tree (* wildcard supported)",
      "  stat <path>               owner, group, mode, size",
      "  file <path>               guess the type from magic bytes",
      "  xxd <file>                hex dump of a file",
      "  strings <file>            printable runs of 4+ characters",
      "  echo <text>               print text (with $VAR expansion)",
      "  history                   commands you have run",
      "  sudo <command>            run a command with elevated rights (simulated)",
      "  clear                     clear the screen",
      "",
      "hint path for this lab: " + (env.hintPath || "(none)")
    ].join("\n");
  }

  /**
   * `ls` — List directory contents, with optional `-a` (show hidden) and
   * `-l` (long format) flags.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments (flags and optional path).
   * @returns {string} Formatted directory listing.
   */
  function cmdLs(env, args) {
    var showAll =
      args.indexOf("-a") >= 0 ||
      args.indexOf("-la") >= 0 ||
      args.indexOf("-al") >= 0;

    var long =
      args.indexOf("-l") >= 0 ||
      args.indexOf("-la") >= 0 ||
      args.indexOf("-al") >= 0;

    var target = args.filter(function (arg) {
      return arg.charAt(0) !== "-";
    })[0];

    var path = resolvePath(env, target);
    var node = lookup(env, path);

    if (!node) {
      return "ls: cannot access '" + target + "': No such file or directory";
    }

    /* Single file — just print its name (or long line) */
    if (!isDir(node)) {
      if (long) {
        return [longLine(env, path, node)].join("\n");
      }
      return node.name || path.split("/").pop();
    }

    /* Directory listing */
    var names = Object.keys(node.children).sort();

    if (!showAll) {
      names = names.filter(function (fileName) {
        return fileName.charAt(0) !== ".";
      });
    }

    if (long) {
      var lines = ["total " + names.length];
      names.forEach(function (fileName) {
        var childPath =
          path === "/" ? "/" + fileName : path + "/" + fileName;
        lines.push(longLine(env, childPath, node.children[fileName]));
      });
      return lines.join("\n");
    }

    return names.join("  ") || "(empty)";
  }

  /**
   * Format one entry for `ls -l` output.
   * @param {Object} env  - Current environment (unused but kept for consistency).
   * @param {string} path - Absolute path of the node.
   * @param {Object} node - The VFS node.
   * @returns {string} A single long-format line.
   */
  function longLine(env, path, node) {
    var DEFAULT_DIR_SIZE = 4096;
    var size = isDir(node)
      ? DEFAULT_DIR_SIZE
      : String(node.content || "").length;

    var name = node.name || path.split("/").pop();

    return [
      modeString(node),
      node.owner,
      node.group,
      String(size).padStart(6),
      node.mtime || "-",
      name
    ].join(" ");
  }

  /**
   * `cat` — Print the contents of a file.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments.
   * @param {boolean}  sudo - Whether the command was prefixed with `sudo`.
   * @returns {string} File contents or error message.
   */
  function cmdCat(env, args, sudo) {
    var target = args.filter(function (arg) {
      return arg.charAt(0) !== "-";
    })[0];

    if (!target) {
      return "cat: missing file operand";
    }

    var path = resolvePath(env, target);
    var node = lookup(env, path);

    if (!node) {
      return "cat: " + target + ": No such file or directory";
    }
    if (isDir(node)) {
      return "cat: " + target + ": Is a directory";
    }

    if (!readable(env, node, sudo)) {
      var hint =
        env.sudoers.indexOf(env.user) >= 0
          ? " - sudo is available for you"
          : "";
      return (
        "cat: " + target + ": Permission denied  (mode " + node.mode +
        ", owner " + node.owner + ", group " + node.group +
        "; you are '" + env.user + "'" + hint + ")"
      );
    }

    env.lastPath = path;
    return node.content || "(empty file)";
  }

  /**
   * `head` / `tail` — Print the first or last N lines of a file.
   * @param {Object}   env   - Current environment.
   * @param {string[]} args  - Parsed arguments (may include `-n <count>`).
   * @param {string}   which - Either "head" or "tail".
   * @returns {string} Selected lines or error message.
   */
  function cmdHeadTail(env, args, which) {
    var DEFAULT_LINE_COUNT = 10;
    var lineCount = DEFAULT_LINE_COUNT;

    /* Parse optional -n <count> flag */
    var flagIndex = args.indexOf("-n");
    if (flagIndex >= 0 && args[flagIndex + 1]) {
      lineCount = parseInt(args[flagIndex + 1], 10) || DEFAULT_LINE_COUNT;
      /* Remove the count value so it doesn't get treated as a filename */
      args = args.filter(function (_, idx) {
        return idx !== flagIndex + 1;
      });
    }

    var target = args.filter(function (arg) {
      return arg.charAt(0) !== "-";
    })[0];

    var node = lookup(env, resolvePath(env, target || ""));

    if (!node || isDir(node)) {
      return which + ": cannot read '" + target + "'";
    }

    var lines = String(node.content || "").split("\n");

    if (which === "head") {
      return lines.slice(0, lineCount).join("\n");
    }
    return lines.slice(-lineCount).join("\n");
  }

  /**
   * `grep` — Recursively search for a pattern in files.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments (may include `-i` for case-insensitive).
   * @param {boolean}  sudo - Whether the command was prefixed with `sudo`.
   * @returns {string} Matching lines in `path:lineNo:text` format, or error.
   */
  function cmdGrep(env, args, sudo) {
    var insensitive = args.indexOf("-i") >= 0;

    var positional = args.filter(function (arg) {
      return arg.charAt(0) !== "-";
    });
    var pattern = positional[0];
    var target  = positional[1];

    if (!pattern) {
      return "grep: missing pattern";
    }
    env.lastPattern = pattern;

    var startNode = lookup(env, resolvePath(env, target || env.cwd));
    if (!startNode) {
      return "grep: " + target + ": No such file or directory";
    }

    var startPath = resolvePath(env, target || env.cwd);

    /* If the target is a directory, search all files beneath it */
    var fileEntries = isDir(startNode)
      ? walk(startNode, startPath, []).filter(function (entry) {
          return !isDir(entry.node);
        })
      : [{ path: startPath, node: startNode }];

    var regex;
    try {
      regex = new RegExp(pattern, insensitive ? "i" : "");
    } catch (parseError) {
      return "grep: invalid pattern";
    }

    var matchingLines = [];

    fileEntries.forEach(function (entry) {
      if (!readable(env, entry.node, sudo)) {
        matchingLines.push("grep: " + entry.path + ": Permission denied");
        return;
      }

      String(entry.node.content || "").split("\n").forEach(function (line, lineIndex) {
        if (regex.test(line)) {
          matchingLines.push(
            entry.path + ":" + (lineIndex + 1) + ":" + line
          );
          env.lastPath = entry.path;
        }
      });
    });

    return matchingLines.length ? matchingLines.join("\n") : "(no matches)";
  }

  /**
   * `find` — Search the entire VFS for files whose names match a glob pattern.
   * Supports `*` as a wildcard.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments; first non-flag arg is the pattern.
   * @returns {string} Matching paths, one per line, or "(no matches)".
   */
  function cmdFind(env, args) {
    var pattern = args.filter(function (arg) {
      return arg.charAt(0) !== "-";
    })[0] || "*";

    /* Convert glob pattern to a regex: escape special chars, replace * with .* */
    var regexSource =
      "^" +
      pattern
        .split("*")
        .map(function (literal) {
          return literal.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
        })
        .join(".*") +
      "$";

    var globRegex = new RegExp(regexSource);

    var matchingPaths = allNodes(env)
      .map(function (entry) {
        return entry.path;
      })
      .filter(function (filePath) {
        var baseName = filePath.split("/").pop();
        return globRegex.test(baseName) || globRegex.test(filePath);
      });

    return matchingPaths.length ? matchingPaths.join("\n") : "(no matches)";
  }

  /**
   * `stat` — Display metadata (size, type, mode, owner) for a path.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments; first arg is the target path.
   * @returns {string} Multi-line stat output or error.
   */
  function cmdStat(env, args) {
    var target = args[0];
    var node = lookup(env, resolvePath(env, target || ""));

    if (!node) {
      return "stat: cannot stat '" + target + "'";
    }

    var DEFAULT_DIR_SIZE = 4096;
    var size = isDir(node)
      ? DEFAULT_DIR_SIZE
      : String(node.content || "").length;

    var type = isDir(node) ? "directory" : "regular file";

    return [
      "  File: " + (target || "/"),
      "  Size: " + size + "   Type: " + type,
      "  Mode: " + node.mode + "   Owner: " + node.owner + "   Group: " + node.group,
      "  Modified: " + (node.mtime || "-")
    ].join("\n");
  }

  /**
   * `file` — Guess the type of a file from its magic bytes / metadata.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments; first arg is the target path.
   * @returns {string} Type description or error.
   */
  function cmdFile(env, args) {
    var node = lookup(env, resolvePath(env, args[0] || ""));

    if (!node) {
      return "file: cannot open '" + args[0] + "'";
    }
    if (isDir(node)) {
      return args[0] + ": directory";
    }

    return args[0] + ": " + (node.fileType || "ASCII text");
  }

  /**
   * `xxd` — Produce a hex dump of a file's contents.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments; first arg is the target path.
   * @param {boolean}  sudo - Whether the command was prefixed with `sudo`.
   * @returns {string} Hex dump output or error.
   */
  function cmdXxd(env, args, sudo) {
    var node = lookup(env, resolvePath(env, args[0] || ""));

    if (!node) {
      return "xxd: cannot open '" + args[0] + "'";
    }
    if (!readable(env, node, sudo)) {
      return "xxd: " + args[0] + ": Permission denied";
    }

    var BYTES_PER_LINE = 16;
    var MAX_BYTES = 480;
    return CTF.hexdump(
      CTF.utf8Bytes(String(node.content || "")),
      { width: BYTES_PER_LINE, max: MAX_BYTES }
    );
  }

  /**
   * `strings` — Extract printable character runs from a file.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments; first arg is the target path.
   * @param {boolean}  sudo - Whether the command was prefixed with `sudo`.
   * @returns {string} Extracted strings or error.
   */
  function cmdStrings(env, args, sudo) {
    var node = lookup(env, resolvePath(env, args[0] || ""));

    if (!node) {
      return "strings: cannot open '" + args[0] + "'";
    }
    if (!readable(env, node, sudo)) {
      return "strings: " + args[0] + ": Permission denied";
    }

    var MIN_RUN_LENGTH = 4;
    var runs = CTF.strings(
      CTF.utf8Bytes(String(node.content || "")),
      MIN_RUN_LENGTH
    );

    return runs.length ? runs.join("\n") : "(no printable runs)";
  }

  /**
   * `echo` — Print text with shell-style `$VAR` expansion.
   * @param {Object}   env  - Current environment.
   * @param {string[]} args - Parsed arguments (words to echo).
   * @returns {string} Expanded text.
   */
  function cmdEcho(env, args) {
    return args.join(" ").replace(
      /\$([A-Za-z_][A-Za-z0-9_]*)/g,
      function (_, varName) {
        if (varName === "USER")     return env.user;
        if (varName === "HOME")     return "/home/" + env.user;
        if (varName === "PWD")      return env.cwd;
        if (varName === "HOSTNAME") return "lab-nullpoint-03";
        return "";
      }
    );
  }

  // ── Command Dispatch Table ────────────────────────────────────────────────

  var COMMANDS = {
    help:    cmdHelp,

    pwd: function (env) {
      return env.cwd;
    },

    whoami: function (env) {
      return env.user;
    },

    id: function (env) {
      return (
        "uid=1000(" + env.user + ") gid=1000(" + env.user + ") groups=" +
        env.groups.join(",")
      );
    },

    ls:  cmdLs,
    dir: cmdLs,

    cd: function (env, args) {
      var path = resolvePath(env, args[0] || "/home/" + env.user);
      var node = lookup(env, path);

      if (!node) {
        return "cd: " + args[0] + ": No such file or directory";
      }
      if (!isDir(node)) {
        return "cd: " + args[0] + ": Not a directory";
      }

      env.cwd = path;
      return null;
    },

    cat:     cmdCat,
    head:    function (env, args, sudo) { return cmdHeadTail(env, args, "head"); },
    tail:    function (env, args, sudo) { return cmdHeadTail(env, args, "tail"); },
    grep:    cmdGrep,
    egrep:   cmdGrep,
    find:    cmdFind,
    stat:    cmdStat,
    file:    cmdFile,
    xxd:     cmdXxd,
    hexdump: cmdXxd,
    strings: cmdStrings,
    echo:    cmdEcho,

    history: function (env) {
      var formatted = env.history.map(function (cmd, index) {
        return "  " + (index + 1) + "  " + cmd;
      });
      return formatted.join("\n") || "(no history yet)";
    },

    date: function () {
      return new Date().toUTCString();
    },

    uname: function () {
      return "lab-nullpoint-03 (simulated training image)";
    },

    hostname: function () {
      return "lab-nullpoint-03";
    },

    env: function (env) {
      return [
        "USER=" + env.user,
        "HOME=/home/" + env.user,
        "PWD=" + env.cwd,
        "HOSTNAME=lab-nullpoint-03",
        "LAB_MODE=simulation"
      ].join("\n");
    },

    man: function (env, args) {
      return "man: no manual entry for '" + (args[0] || "") + "' - try `help`";
    }
  };

  // ── Tokenizer ─────────────────────────────────────────────────────────────

  /**
   * Split a raw command line into tokens, respecting single and double quotes.
   * Quoted substrings are kept as a single token with quotes stripped.
   * @param {string} line - The raw command line string.
   * @returns {string[]} Array of tokens.
   */
  function tokenize(line) {
    var tokens = [];
    var currentToken = "";
    var quoteChar = null; // tracks whether we're inside ' or "

    for (var charIndex = 0; charIndex < line.length; charIndex++) {
      var character = line.charAt(charIndex);

      if (quoteChar) {
        /* Inside a quoted region — close on matching quote */
        if (character === quoteChar) {
          quoteChar = null;
        } else {
          currentToken += character;
        }
      } else if (character === '"' || character === "'") {
        /* Start a new quoted region */
        quoteChar = character;
      } else if (/\s/.test(character)) {
        /* Whitespace outside quotes — flush current token */
        if (currentToken) {
          tokens.push(currentToken);
          currentToken = "";
        }
      } else {
        /* Normal character — append to current token */
        currentToken += character;
      }
    }

    /* Flush any remaining token */
    if (currentToken) {
      tokens.push(currentToken);
    }

    return tokens;
  }

  // ── Command Execution ────────────────────────────────────────────────────

  /** executes one line and returns the text to print (null = no output) */
  CTF.execLine = function (env, rawLine) {
    var line = String(rawLine || "").trim();
    if (!line) {
      return null;
    }

    env.commandsRun++;

    /* Avoid consecutive duplicate entries in history */
    if (env.history[env.history.length - 1] !== line) {
      env.history.push(line);
    }

    var MAX_HISTORY = 200;
    if (env.history.length > MAX_HISTORY) {
      env.history.shift();
    }

    // ── Handle sudo prefix ─────────────────────────────────────────────────
    var sudo = false;
    var tokens = tokenize(line);

    if (tokens[0] === "sudo") {
      if (env.sudoers.indexOf(env.user) < 0) {
        return "sudo: " + env.user + " is not allowed to run sudo on lab-nullpoint-03";
      }
      sudo = true;
      env.sudoUsed++;
      tokens = tokens.slice(1);
      line = "sudo " + line;
    }

    if (tokens[0] === "clear") {
      return "__CLEAR__";
    }

    // ── Dispatch ───────────────────────────────────────────────────────────
    var commandName = tokens[0];
    if (!commandName) {
      return null;
    }

    if (!COMMANDS[commandName]) {
      return commandName + ": command not found  (type `help` for the available commands)";
    }

    try {
      return COMMANDS[commandName](env, tokens.slice(1), sudo);
    } catch (error) {
      return commandName + ": error - " + (error && error.message ? error.message : error);
    }
  };

  CTF.makeEnv = makeEnv;

  // ── Terminal UI ───────────────────────────────────────────────────────────

  /**
   * Create a fully interactive simulated terminal widget and optionally
   * mount it into a container element.
   * @param {Object}      view      - Lab view descriptor (passed to `makeEnv`).
   * @param {HTMLElement} [mountInto] - Optional container to append the terminal to.
   * @returns {Object} Terminal API: `{ env, element, focus(), foundHint(), stats() }`.
   */
  CTF.createTerminal = function (view, mountInto) {
    var env = makeEnv(view);

    // ── Build DOM elements ─────────────────────────────────────────────────
    var box       = CTF.el("div",   { class: "terminal" });
    var output    = CTF.el("div",   { class: "terminal-output mono" });
    var promptRow = CTF.el("div",   { class: "terminal-inputrow" });
    var promptLabel = CTF.el("span", { class: "terminal-prompt mono" });
    var input     = CTF.el("input", {
      class: "terminal-input mono",
      type: "text",
      autocomplete: "off",
      spellcheck: "false",
      "aria-label": "simulated terminal input"
    });

    promptRow.appendChild(promptLabel);
    promptRow.appendChild(input);
    box.appendChild(output);
    box.appendChild(promptRow);

    // ── History navigation state ───────────────────────────────────────────
    var historyIdx  = 0;
    var historyList = [];

    /**
     * Update the prompt label to reflect the current user and working directory.
     */
    function setPrompt() {
      promptLabel.textContent =
        env.user + "@lab-nullpoint-03:" + env.cwd + "$ ";
    }

    /**
     * Append a line of text to the terminal output area.
     * @param {string} text - Text content to display.
     * @param {string} [cls] - Optional CSS class (e.g. "dim", "cmd").
     */
    function print(text, cls) {
      var lineEl = CTF.el("div", {
        class: "terminal-line " + (cls || ""),
        text: text === null || text === undefined ? "" : String(text)
      });
      output.appendChild(lineEl);
      output.scrollTop = output.scrollHeight;
    }

    /**
     * Print the welcome banner when the terminal first loads.
     */
    function banner() {
      print(
        "Nullpoint Lab Terminal - simulated image, no real system access",
        "dim"
      );

      var groupInfo = "logged in as " + env.user +
        " | groups: " + env.groups.join(", ");
      if (env.sudoers.length) {
        groupInfo += " | sudo allowed for: " + env.sudoers.join(", ");
      }
      print(groupInfo, "dim");

      print("type `help` for the command list", "dim");
      print("");
    }

    setPrompt();
    banner();

    // ── Keyboard event handling ────────────────────────────────────────────
    input.addEventListener("keydown", function (ev) {

      // ── Enter: execute command ───────────────────────────────────────────
      if (ev.key === "Enter") {
        var line = input.value;
        input.value = "";
        historyList.push(line);
        historyIdx = historyList.length;

        print(promptLabel.textContent + line, "cmd");

        var result = CTF.execLine(env, line);

        if (result === "__CLEAR__") {
          output.textContent = "";
        } else if (result) {
          String(result).split("\n").forEach(function (outputLine) {
            print(outputLine);
          });
        }

        setPrompt();

        /* Notify the learner when they access the hinted path */
        if (env.hintPath && result && String(result).indexOf(env.hintPath) >= 0) {
          print("-- you opened the hinted path: " + env.hintPath, "dim");
        }

      // ── Arrow Up: previous history entry ─────────────────────────────────
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (historyIdx > 0) {
          historyIdx--;
          input.value = historyList[historyIdx];
        }

      // ── Arrow Down: next history entry ───────────────────────────────────
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (historyIdx < historyList.length - 1) {
          historyIdx++;
          input.value = historyList[historyIdx];
        } else {
          historyIdx = historyList.length;
          input.value = "";
        }

      // ── Tab: autocomplete file / directory names ─────────────────────────
      } else if (ev.key === "Tab") {
        ev.preventDefault();
        var tokens     = tokenize(input.value);
        var lastToken  = tokens[tokens.length - 1] || "";
        var hasSlash   = lastToken.indexOf("/") >= 0;

        /* Determine which directory to search for completions */
        var completionDirPath = hasSlash
          ? resolvePath(env, lastToken.slice(0, lastToken.lastIndexOf("/")) || "/")
          : env.cwd;

        var prefix = hasSlash
          ? lastToken.slice(lastToken.lastIndexOf("/") + 1)
          : lastToken;

        var completionDir = lookup(env, completionDirPath);

        if (completionDir && isDir(completionDir)) {
          var matches = Object.keys(completionDir.children).filter(function (name) {
            return name.indexOf(prefix) === 0;
          });

          if (matches.length === 1) {
            /* Single match — replace the last token with the completed name */
            var pathPrefix = hasSlash
              ? lastToken.slice(0, lastToken.lastIndexOf("/") + 1)
              : "";
            tokens[tokens.length - 1] = pathPrefix + matches[0];
            input.value = tokens.join(" ");
          } else if (matches.length > 1) {
            /* Multiple matches — display them all */
            print(matches.join("  "), "dim");
          }
        }

      // ── Ctrl+L: clear screen ─────────────────────────────────────────────
      } else if (ev.key === "l" && ev.ctrlKey) {
        ev.preventDefault();
        output.textContent = "";
      }
    });

    // ── Click-to-focus ──────────────────────────────────────────────────────
    box.addEventListener("click", function (ev) {
      if (ev.target === box || ev.target === output) {
        input.focus();
      }
    });

    if (mountInto) {
      mountInto.appendChild(box);
    }

    /* Auto-focus the input after the DOM has settled */
    setTimeout(function () {
      try { input.focus(); } catch (focusError) { /* ignore */ }
    }, 0);

    // ── Public API ──────────────────────────────────────────────────────────
    return {
      env:     env,
      element: box,

      /**
       * Focus the terminal input field.
       */
      focus: function () {
        input.focus();
      },

      /** true once the learner has seen the hinted file with cat/grep */
      foundHint: function () {
        var path = env.hintPath;
        if (!path) {
          return env.commandsRun > 2;
        }

        return env.history.some(function (line) {
          var isReadCommand =
            /^(sudo )?(cat|grep|head|tail|xxd|strings)\b/.test(line.trim());
          var mentionsHintFile =
            line.indexOf(path.split("/").pop()) >= 0;
          return isReadCommand && mentionsHintFile;
        });
      },

      /**
       * Return a snapshot of terminal usage statistics.
       * @returns {Object} `{ commandsRun, sudoUsed, lastPath, hintFound }`.
       */
      stats: function () {
        return {
          commandsRun: env.commandsRun,
          sudoUsed:    env.sudoUsed,
          lastPath:    env.lastPath,
          hintFound:   CTF.createTerminal && env.history.length > 0
        };
      }
    };
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
