/* ============================================================================
 * weblab.js - simulated web labs (inert by design)
 * ----------------------------------------------------------------------------
 * WEB labs, the SQL shape-evaluator lab, and the XSS sandbox. The rule that
 * drives every function here: user-supplied or dataset-supplied strings are
 * only ever rendered as escaped text. Nothing is assigned to innerHTML, no
 * script tag is created, no request is made, no database is contacted.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});
  var el = CTF.el;

  // ── Helper Functions ──────────────────────────────────────────────────────

  /**
   * Create a `<pre>` element displaying the given text.
   *
   * @param {*}      text - Value to display (coerced to string; null/undefined become "").
   * @param {string} [cls] - Optional CSS class appended to the base "mono" class.
   * @returns {HTMLPreElement} The constructed `<pre>` element.
   */
  function pre(text, cls) {
    var displayText = (text === undefined || text === null) ? "" : text;
    return el("pre", {
      class: "mono " + (cls || "lab-pre"),
      text: String(displayText)
    });
  }

  /**
   * Create a sub-heading `<div>` with the "sub-head" class.
   *
   * @param {string} title - Heading text.
   * @returns {HTMLDivElement} The constructed heading element.
   */
  function head(title) {
    return el("div", { class: "sub-head", text: title });
  }

  /**
   * Describe what a parsing sink would build from the given text.
   * The description is returned as a plain string — the markup is never
   * actually created or inserted.
   *
   * @param {string} text - User-supplied or sample markup string.
   * @returns {string} A human-readable description of the markup structure.
   */
  /** What a parsing sink would build from this text, described - never built. */
  function describeMarkup(text) {
    var tagRe = /\<\s*\/?\s*([a-zA-Z][a-zA-Z0-9-]*)/g;
    var found = [];
    var match;

    while ((match = tagRe.exec(String(text))) !== null) {
      found.push(match[1].toLowerCase());
    }

    if (!found.length) {
      return "no tags recognised - the text would render as plain characters";
    }

    var hasEventHandlers = /\son[a-z]+\s*=/i.test(String(text))
      ? " and at least one inline event handler attribute (on*=)"
      : "";

    var hasScriptTag = /\<\s*script/i.test(String(text))
      ? " including a script element, which would execute on insert"
      : "";

    return "would create element(s): " + found.join(", ") + hasEventHandlers + hasScriptTag;
  }

  // ── WEB Lab (Safe vs Unsafe / Traffic / Findings / Token / Code) ──────────

  /**
   * Render a web lab into the given host element.
   * Supports multiple modes: "safe-vs-unsafe", "traffic", "findings",
   * "token", and the default "code" review mode.
   *
   * @param {HTMLElement} host - Container element to append lab content into.
   * @param {Object}      d    - Lab configuration data.
   * @param {string}      [d.mode="code"] - Lab display mode.
   * @returns {{ mode: string }} Object indicating which mode was rendered.
   */
  CTF.renderWebLab = function (host, d) {
    var mode = d.mode || "code";

    // ── Mode: safe-vs-unsafe ──

    if (mode === "safe-vs-unsafe") {
      var unsafeOut = el("div", { class: "lab-result bad" });
      var safeOut = el("div", { class: "lab-result good" });
      var input = el("input", {
        class: "input mono",
        type: "text",
        value: d.sample || "",
        spellcheck: "false"
      });
      var btn = el("button", { class: "btn", text: "RENDER IN SIMULATION" });

      /**
       * Run the safe-vs-unsafe comparison with the current input value.
       * Populates both output panels with escaped text descriptions.
       */
      function run() {
        var value = input.value;

        // Unsafe sink output
        unsafeOut.textContent = "";
        unsafeOut.appendChild(el("div", {
          class: "kv",
          text: "sink: " + (d.unsafeLine || "innerHTML")
        }));
        unsafeOut.appendChild(el("div", {
          class: "kv",
          text: "rendered text (escaped, inert): "
        }));
        unsafeOut.appendChild(pre(value));
        unsafeOut.appendChild(el("div", {
          class: "kv",
          text: "effect: " + describeMarkup(value)
        }));

        // Safe sink output
        safeOut.textContent = "";
        safeOut.appendChild(el("div", {
          class: "kv",
          text: "sink: " + (d.safeLine || "textContent")
        }));
        safeOut.appendChild(el("div", {
          class: "kv",
          text: "rendered text (as literal characters): "
        }));
        safeOut.appendChild(pre(value));
        safeOut.appendChild(el("div", {
          class: "kv",
          text: "effect: no elements are created, the value stays data"
        }));
      }

      btn.addEventListener("click", run);
      run();

      host.appendChild(el("div", { class: "artifact" }, [
        el("div", { class: "artifact-head" }, [
          el("span", { class: "artifact-title", text: "TWO RENDERING PATHS" }),
          el("span", {
            class: "artifact-meta",
            text: d.meta || "simulation only - no markup is ever inserted"
          })
        ]),
        el("div", { class: "artifact-body" }, [
          el("div", { class: "lab-row" }, [
            el("div", { class: "lab-card bad" }, [
              head("WIDGET A (unsafe sink)"),
              pre(d.unsafeLine)
            ]),
            el("div", { class: "lab-card good" }, [
              head("WIDGET B (safe sink)"),
              pre(d.safeLine)
            ])
          ]),
          head("TYPE A VALUE AND COMPARE THE TWO SINKS"),
          el("div", { class: "lab-inputrow" }, [input, btn]),
          el("div", { class: "lab-row" }, [
            el("div", { class: "lab-card bad" }, [
              head("WIDGET A OUTPUT"),
              unsafeOut
            ]),
            el("div", { class: "lab-card good" }, [
              head("WIDGET B OUTPUT"),
              safeOut
            ])
          ]),
          el("div", {
            class: "lab-note",
            text: "Both outputs above are text. This page never assigns your value to innerHTML, so nothing you type can run."
          })
        ])
      ]));
      return { mode: mode };
    }

    // ── Mode: traffic ──

    if (mode === "traffic") {
      var exchangeRows = (d.exchanges || []).map(function (exchange, index) {
        return el("div", { class: "exchange" }, [
          head("EXCHANGE " + (index + 1)),
          pre(exchange.request, "req"),
          pre(exchange.response, "res")
        ]);
      });

      host.appendChild(el("div", { class: "artifact" }, [
        el("div", { class: "artifact-head" }, [
          el("span", { class: "artifact-title", text: "SIMULATED HTTP EXCHANGES" }),
          el("span", {
            class: "artifact-meta",
            text: d.meta || "fictional hosts, no network traffic"
          })
        ]),
        el("div", { class: "artifact-body" }, exchangeRows)
      ]));
      return { mode: mode };
    }

    // ── Mode: findings ──

    if (mode === "findings") {
      var tableRows = (d.findings || []).map(function (finding) {
        return [finding.id, finding.text];
      });

      host.appendChild(el("div", { class: "artifact" }, [
        el("div", { class: "artifact-head" }, [
          el("span", { class: "artifact-title", text: "FINDINGS TO TRIAGE" }),
          el("span", { class: "artifact-meta", text: d.meta || "" })
        ]),
        el("div", { class: "artifact-body" }, [
          el("table", { class: "data-table" }, [
            el("thead", {}, [
              el("tr", {}, [
                el("th", { text: "ID" }),
                el("th", { text: "FINDING" })
              ])
            ]),
            el("tbody", {}, tableRows.map(function (row) {
              return el("tr", {}, [
                el("td", { class: "mono", text: row[0] }),
                el("td", { text: row[1] })
              ]);
            }))
          ]),
          el("div", {
            class: "lab-note",
            text: "Submit the ordering with '>' between labels, for example F1>F2>F3>F4."
          })
        ])
      ]));
      return { mode: mode };
    }

    // ── Mode: token ──

    if (mode === "token") {
      var decoded = el("div", { class: "token-decoded" });
      var tokenInput = el("input", {
        class: "input mono",
        type: "text",
        placeholder: "paste a three-part token here",
        spellcheck: "false"
      });
      var decodeBtn = el("button", {
        class: "btn",
        text: "DECODE PARTS (base64url)"
      });

      /**
       * Decode a base64url-encoded segment into a plain string.
       *
       * @param {string} segment - Base64url-encoded segment.
       * @returns {string} Decoded string.
       */
      function b64urlDecode(segment) {
        var normalized = String(segment)
          .replace(/-/g, "+")
          .replace(/_/g, "/");

        while (normalized.length % 4) {
          normalized += "=";
        }

        return CTF.b64decodeSafe(normalized);
      }

      /**
       * Decode the token from the input field and display the segments.
       */
      function doDecode() {
        var parts = String(tokenInput.value || "").split(".");

        decoded.textContent = "";
        decoded.appendChild(el("div", {
          class: "kv",
          text: "segment count: " + parts.length
        }));

        var segmentLabels = ["header", "payload", "signature"];

        segmentLabels.forEach(function (label, segIndex) {
          if (segIndex >= parts.length) {
            return;
          }

          var rawSegment = parts[segIndex];
          decoded.appendChild(head(label.toUpperCase() + " SEGMENT"));
          decoded.appendChild(pre(
            "raw: " + (rawSegment.length ? rawSegment : "(empty)")
          ));

          if (segIndex < 2 && rawSegment.length) {
            // Header or payload: attempt base64url decode
            var decodedText = "(not decodable)";
            try {
              decodedText = b64urlDecode(rawSegment);
            } catch (decodeError) {
              decodedText = "(not decodable: " + decodeError.message + ")";
            }
            decoded.appendChild(pre("decoded: " + decodedText));
          } else if (segIndex === 2) {
            // Signature segment
            var sigStatus = rawSegment.length
              ? "yes (" + rawSegment.length + " chars)"
              : "NO - empty segment";
            decoded.appendChild(pre("signature present: " + sigStatus));
          }
        });
      }

      decodeBtn.addEventListener("click", doDecode);

      // Build token list with "load into decoder" buttons
      var tokenList = el("div", { class: "token-list" },
        (d.tokens || []).map(function (token) {
          var row = el("div", { class: "token-row" }, [
            el("div", { class: "kv", text: token.label }),
            pre(token.value),
            el("button", {
              class: "btn tiny",
              text: "load into decoder",
              onclick: function () {
                tokenInput.value = token.value;
                doDecode();
              }
            })
          ]);
          return row;
        })
      );

      // Build the optional token assembler (forge box)
      var forgeBox = el("div", { class: "forge-box" });

      if (d.forgeParts) {
        var headerIn = el("input", {
          class: "input mono",
          type: "text",
          value: d.forgeParts.header || "",
          spellcheck: "false"
        });
        var payloadIn = el("input", {
          class: "input mono",
          type: "text",
          value: d.forgeParts.payload || "",
          spellcheck: "false"
        });
        var forgeOut = pre("");
        var forgeBtn = el("button", {
          class: "btn",
          text: "BUILD TOKEN (base64url, no signing)"
        });

        forgeBtn.addEventListener("click", function () {
          var headerB64 = CTF.b64encode(headerIn.value)
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
          var payloadB64 = CTF.b64encode(payloadIn.value)
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
          forgeOut.textContent = headerB64 + "." + payloadB64 + ".";
        });

        forgeBox.appendChild(head("TOKEN ASSEMBLER - edits text only, nothing is signed or sent"));
        forgeBox.appendChild(el("div", { class: "lab-inputrow" }, [
          el("label", { text: "header json: " }),
          headerIn
        ]));
        forgeBox.appendChild(el("div", { class: "lab-inputrow" }, [
          el("label", { text: "payload json: " }),
          payloadIn
        ]));
        forgeBox.appendChild(forgeBtn);
        forgeBox.appendChild(forgeOut);
      }

      host.appendChild(el("div", { class: "artifact" }, [
        el("div", { class: "artifact-head" }, [
          el("span", { class: "artifact-title", text: "TOKEN LAB" }),
          el("span", {
            class: "artifact-meta",
            text: d.meta || "dummy secret, fictional service"
          })
        ]),
        el("div", { class: "artifact-body" }, [
          head("SERVER-SIDE VALIDATOR (inert code listing)"),
          pre(d.code, "code-block"),
          head("TOKENS CAPTURED IN THE LAB"),
          tokenList,
          head("DECODER"),
          el("div", { class: "lab-inputrow" }, [tokenInput, decodeBtn]),
          decoded,
          forgeBox
        ])
      ]));
      return { mode: mode };
    }

    // ── Mode: code (default) ──

    var extra = [];

    if (d.simulatedFields) {
      extra.push(head("FIELDS AT THE TRUST BOUNDARY"));
      extra.push(el("table", { class: "data-table" }, [
        el("thead", {}, [
          el("tr", {}, [
            el("th", { text: "FIELD" }),
            el("th", { text: "SAMPLE VALUE" }),
            el("th", { text: "VALIDATION APPLIED" })
          ])
        ]),
        el("tbody", {}, d.simulatedFields.map(function (field) {
          return el("tr", {}, [
            el("td", { class: "mono", text: field.name }),
            el("td", { class: "mono", text: field.sample }),
            el("td", { text: field.validation })
          ]);
        }))
      ]));
    }

    host.appendChild(el("div", { class: "artifact" }, [
      el("div", { class: "artifact-head" }, [
        el("span", { class: "artifact-title", text: "SIMULATED APPLICATION" }),
        el("span", {
          class: "artifact-meta",
          text: d.meta || "inert code listing"
        })
      ]),
      el("div", { class: "artifact-body" }, [
        head("CODE UNDER REVIEW"),
        pre(d.code, "code-block")
      ].concat(extra))
    ]));
    return { mode: "code" };
  };

  // ── SQL Lab ───────────────────────────────────────────────────────────────

  /**
   * A tiny SQL *shape* evaluator. It understands exactly one statement shape
   * against the dummy table and never executes anything else.
   *
   * @param {Object[]} table - Array of row objects representing the dummy table.
   * @param {string}   sql   - The SQL statement to evaluate.
   * @returns {{ ok: boolean, error?: string, rows: Object[], notes?: string[], sql?: string, where?: string }}
   *   Result object with matched rows and optional notes/errors.
   */
  function evaluateSql(table, sql) {
    var statementMatch = /^select\s+\*\s+from\s+users\s+where\s+(.+)$/i.exec(String(sql).trim());

    if (!statementMatch) {
      return {
        ok: false,
        error: "this lab only evaluates: SELECT * FROM users WHERE ...",
        rows: []
      };
    }

    var whereClause = statementMatch[1];

    /**
     * Evaluate a WHERE expression against a single row.
     * Supports OR and AND operators.
     *
     * @param {string} expr - WHERE clause expression.
     * @param {Object} row  - A table row to test.
     * @returns {{ ok?: boolean, value?: boolean, error?: string }}
     */
    function evalExpr(expr, row) {
      var orParts = expr.split(/\s+or\s+/i);

      return orParts.some(function (orPart) {
        return orPart.split(/\s+and\s+/i).every(function (atom) {
          return evalAtom(atom.trim(), row);
        });
      });
    }

    /**
     * Evaluate a single comparison atom (e.g. "username = 'admin'").
     *
     * @param {string} atom - Single comparison expression.
     * @param {Object} row  - A table row to test.
     * @returns {{ ok?: boolean, value?: boolean, error?: string }}
     */
    function evalAtom(atom, row) {
      var eqMatch = /^(.*?)\s*(=|!=|<>)\s*(.*)$/.exec(atom);

      if (!eqMatch) {
        return { ok: false, error: "unsupported expression: " + atom };
      }

      var left = resolveValue(eqMatch[1].trim(), row);
      var right = resolveValue(eqMatch[3].trim(), row);

      if (left.error || right.error) {
        return left.error ? left : right;
      }

      var operator = eqMatch[2];
      if (operator === "=") {
        return { ok: true, value: left.value === right.value };
      }
      return { ok: true, value: left.value !== right.value };
    }

    /**
     * Resolve a SQL token to its value. Handles quoted strings, numeric
     * literals, and column name lookups.
     *
     * @param {string} token - Raw SQL token.
     * @param {Object} row   - A table row for column lookups.
     * @returns {{ value?: string, error?: string }}
     */
    function resolveValue(token, row) {
      var trimmed = token.trim();

      // Quoted string literal
      var quoted = /^'([\s\S]*)'$/.exec(trimmed);
      if (quoted) {
        return { value: quoted[1] };
      }

      // Numeric literal
      if (/^\d+$/.test(trimmed)) {
        return { value: trimmed };
      }

      // Column name lookup (case-insensitive)
      var colName = Object.keys(row).filter(function (key) {
        return key.toLowerCase() === trimmed.toLowerCase();
      })[0];

      if (colName) {
        return { value: String(row[colName]) };
      }

      return { error: "unknown identifier: " + trimmed };
    }

    // Evaluate every row against the WHERE clause
    var matchedRows = [];
    var notes = [];

    for (var rowIndex = 0; rowIndex < table.length; rowIndex++) {
      var result = evalExpr(whereClause, table[rowIndex]);

      if (result.error) {
        return { ok: false, error: result.error, rows: [], sql: sql };
      }

      if (result.value) {
        matchedRows.push(table[rowIndex]);
      }
    }

    // Check for SQL comment markers in the WHERE clause
    if (/#|--|\/\*/.test(whereClause)) {
      notes.push("a comment marker appears in the query text - everything after it is ignored");
    }

    return {
      ok: true,
      rows: matchedRows,
      notes: notes,
      sql: sql,
      where: whereClause
    };
  }

  /**
   * Render the SQL injection shape lab into the given host element.
   * Provides a vulnerable query builder, a parameterised alternative,
   * and an in-memory evaluator against a dummy user table.
   *
   * @param {HTMLElement} host - Container element to append lab content into.
   * @param {Object}      d    - Lab configuration data.
   * @param {Object[]}    d.table       - Dummy table rows.
   * @param {string}      d.builder     - Vulnerable SQL template with <username> and <pin> placeholders.
   * @param {string}      d.safeBuilder - Parameterised SQL alternative.
   * @returns {{ mode: string, run: Function, evaluate: Function }}
   */
  CTF.renderSqlLab = function (host, d) {
    var table = d.table || [];

    var usernameIn = el("input", {
      class: "input mono",
      type: "text",
      value: "guest",
      spellcheck: "false"
    });
    var pinIn = el("input", {
      class: "input mono",
      type: "text",
      value: "1234",
      spellcheck: "false"
    });
    var sqlOut = pre("");
    var resultOut = el("div", { class: "lab-result" });
    var statusOut = el("div", { class: "lab-note" });

    /**
     * Execute the simulated SQL query using current input field values.
     * Updates the output panels with query text, matched rows, and status.
     */
    function run() {
      var sql = d.builder
        .replace("<username>", usernameIn.value)
        .replace("<pin>", pinIn.value);

      sqlOut.textContent = sql;
      resultOut.textContent = "";

      var result = evaluateSql(table, sql);

      if (!result.ok) {
        statusOut.textContent = "evaluator: " + result.error;
        statusOut.className = "lab-note bad";
        return;
      }

      // Build status message
      if (result.rows.length) {
        var notesSuffix = result.notes.length
          ? " - " + result.notes.join("; ")
          : "";
        statusOut.textContent = "returned " + result.rows.length + " row(s)" + notesSuffix;
      } else {
        statusOut.textContent = "returned 0 rows (login would fail)";
      }

      statusOut.className = "lab-note " + (result.rows.length ? "bad" : "good");

      // Render matched rows as a table
      if (result.rows.length) {
        var columnNames = Object.keys(result.rows[0]);

        resultOut.appendChild(el("table", { class: "data-table" }, [
          el("thead", {}, [
            el("tr", {}, columnNames.map(function (colName) {
              return el("th", { text: colName });
            }))
          ]),
          el("tbody", {}, result.rows.map(function (row) {
            return el("tr", {}, columnNames.map(function (colName) {
              return el("td", { class: "mono", text: String(row[colName]) });
            }));
          }))
        ]));
      }

      var firstUsername = result.rows.length ? result.rows[0].username : "(none)";
      resultOut.appendChild(el("div", {
        class: "kv",
        text: "first returned username: " + firstUsername
      }));
    }

    var runBtn = el("button", { class: "btn", text: "RUN (SIMULATED)" });
    runBtn.addEventListener("click", run);

    var safeBtn = el("button", { class: "btn ghost", text: "SHOW PARAMETERISED VERSION" });
    var safeOut = pre("");

    safeBtn.addEventListener("click", function () {
      safeOut.textContent = d.safeBuilder +
        "\n\n-- the driver sends the statement and the values separately:\n" +
        "--   parameters: [ " + JSON.stringify(usernameIn.value) +
        ", " + JSON.stringify(pinIn.value) + " ]\n" +
        "-- no input can change the shape of the statement, so no tautology can be injected.";
    });

    // Determine column headers for the dummy table display
    var defaultColumns = { username: "", pin: "", role: "" };
    var tableColumns = Object.keys(table[0] || defaultColumns);

    host.appendChild(el("div", { class: "artifact" }, [
      el("div", { class: "artifact-head" }, [
        el("span", { class: "artifact-title", text: "SQL SHAPE LAB" }),
        el("span", {
          class: "artifact-meta",
          text: d.meta || "dummy in-memory table only"
        })
      ]),
      el("div", { class: "artifact-body" }, [
        head("DUMMY TABLE (three fictional rows)"),
        el("table", { class: "data-table" }, [
          el("thead", {}, [
            el("tr", {}, tableColumns.map(function (colName) {
              return el("th", { text: colName });
            }))
          ]),
          el("tbody", {}, table.map(function (row) {
            return el("tr", {}, Object.keys(row).map(function (colName) {
              return el("td", { class: "mono", text: String(row[colName]) });
            }));
          }))
        ]),
        head("VULNERABLE BUILDER"),
        pre(d.builder),
        head("INPUTS"),
        el("div", { class: "lab-inputrow" }, [
          el("label", { text: "username: " }),
          usernameIn
        ]),
        el("div", { class: "lab-inputrow" }, [
          el("label", { text: "pin: " }),
          pinIn
        ]),
        el("div", { class: "lab-inputrow" }, [runBtn, safeBtn]),
        head("GENERATED QUERY TEXT"),
        sqlOut,
        head("RESULT"),
        statusOut,
        resultOut,
        head("PARAMETERISED ALTERNATIVE"),
        safeOut,
        el("div", {
          class: "lab-note",
          text: "This lab evaluates one fixed statement shape against the dummy rows above. It is not a database, it cannot be extended, and nothing leaves the page."
        })
      ])
    ]));

    run();

    return {
      mode: "sql",
      run: run,
      evaluate: function (username, pin) {
        return evaluateSql(
          table,
          d.builder.replace("<username>", username).replace("<pin>", pin)
        );
      }
    };
  };

  // ── XSS Sandbox ───────────────────────────────────────────────────────────

  /**
   * Render the XSS sandbox lab into the given host element.
   * The sandbox analyses user input as text — it never executes markup.
   *
   * @param {HTMLElement} host - Container element to append lab content into.
   * @param {Object}      d    - Lab configuration data.
   * @param {string}      d.code            - Code listing of the vulnerable widget.
   * @param {string}      d.sink            - Name of the unsafe sink (e.g. "innerHTML").
   * @param {string[]}    [d.inertSamples]  - Pre-built sample payloads.
   * @param {string[]}    [d.safeAlternatives] - List of safe alternative sinks.
   * @returns {{ mode: string, analyse: Function }}
   */
  CTF.renderXssSandbox = function (host, d) {
    var input = el("textarea", {
      class: "input mono",
      rows: "2",
      spellcheck: "false"
    });
    input.value = (d.inertSamples && d.inertSamples[0]) || "";

    var out = el("div", { class: "lab-result" });
    var btn = el("button", { class: "btn", text: "ANALYSE (INERT)" });

    /**
     * Analyse the current input value and display the results.
     * Describes what an unsafe sink would do vs. a safe sink.
     */
    function analyse() {
      var value = input.value;
      out.textContent = "";

      out.appendChild(el("div", {
        class: "kv",
        text: "value length: " + value.length + " characters"
      }));

      // Unsafe sink analysis
      out.appendChild(head("HOW THE UNSAFE WIDGET WOULD HANDLE IT"));
      out.appendChild(pre(d.code));
      out.appendChild(el("div", { class: "kv", text: "sink: " + d.sink }));
      out.appendChild(el("div", {
        class: "kv",
        text: "the value as literal text (escaped, inert):"
      }));
      out.appendChild(pre(value));
      out.appendChild(el("div", {
        class: "kv",
        text: "what that sink would do with it: " + describeMarkup(value)
      }));

      // Safe sink analysis
      out.appendChild(head("WHAT A SAFE SINK DOES INSTEAD"));
      (d.safeAlternatives || []).forEach(function (alternative) {
        out.appendChild(el("div", {
          class: "kv",
          text: "- " + alternative + ": the value stays data, no element or handler is created"
        }));
      });
      out.appendChild(el("div", {
        class: "kv",
        text: "textContent output: " + value
      }));

      // Defence in depth recommendations
      out.appendChild(head("DEFENCE IN DEPTH"));
      out.appendChild(el("div", {
        class: "kv",
        text: "- encode for the output context (HTML body, attribute, URL, JS)"
      }));
      out.appendChild(el("div", {
        class: "kv",
        text: "- validate/allowlist at the boundary"
      }));
      out.appendChild(el("div", {
        class: "kv",
        text: "- Content-Security-Policy with no inline scripts limits what a successful injection can do"
      }));
      out.appendChild(el("div", {
        class: "kv",
        text: "- HttpOnly + Secure on session cookies limits what can be read back"
      }));
    }

    btn.addEventListener("click", analyse);

    // Build sample payload buttons
    var samples = el("div", { class: "lab-inputrow" },
      (d.inertSamples || []).map(function (sampleText, sampleIndex) {
        return el("button", {
          class: "btn tiny ghost",
          text: "sample " + (sampleIndex + 1),
          onclick: function () {
            input.value = sampleText;
            analyse();
          }
        });
      })
    );

    host.appendChild(el("div", { class: "artifact" }, [
      el("div", { class: "artifact-head" }, [
        el("span", { class: "artifact-title", text: "XSS SANDBOX (NON-EXECUTING)" }),
        el("span", {
          class: "artifact-meta",
          text: "your input is analysed as text; this page never executes it"
        })
      ]),
      el("div", { class: "artifact-body" }, [
        head("WIDGET UNDER REVIEW"),
        pre(d.code, "code-block"),
        head("TYPE OR LOAD A VALUE"),
        samples,
        input,
        btn,
        out
      ])
    ]));

    analyse();
    return { mode: "xss", analyse: analyse };
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
