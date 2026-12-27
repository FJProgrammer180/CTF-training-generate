/* ============================================================================
 * artifacts.js - renders challenge evidence into the page
 * ----------------------------------------------------------------------------
 * One renderer per artifact type: cipher text, hex dumps, generated stego
 * images, simulated packet logs, virtual filesystems, web labs, code editors.
 *
 * Nothing is ever fetched, and nothing supplied by the dataset or typed by the
 * learner is inserted as live HTML or executed as script.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});

  // ── DOM Helper Utilities ─────────────────────────────────────────────────

  /**
   * Creates a DOM element with attributes and children.
   * Supports shorthand keys: "class" for className, "text" for textContent,
   * and "on*" for event listeners. Throws if "html" is used (forbidden).
   *
   * @param {string} tag       - HTML tag name (e.g. "div", "span")
   * @param {object} [attrs]   - Attribute map (class, text, onclick, etc.)
   * @param {Array}  [children] - Child nodes or strings to append
   * @returns {HTMLElement} The created element
   */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);

    Object.keys(attrs || {}).forEach(function (key) {
      if (key === "class") {
        node.className = attrs[key];
      } else if (key === "text") {
        node.textContent = attrs[key];
      } else if (key === "html") {
        throw new Error("html injection is not allowed in artifacts.js");
      } else if (key.indexOf("on") === 0) {
        node.addEventListener(key.slice(2), attrs[key]);
      } else if (attrs[key] !== undefined && attrs[key] !== null) {
        node.setAttribute(key, attrs[key]);
      }
    });

    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(
        typeof child === "string" ? document.createTextNode(child) : child
      );
    });

    return node;
  }
  CTF.el = el;

  /**
   * Creates a panel container with a title bar, optional metadata, and body.
   *
   * @param {string} title      - Panel heading text
   * @param {string} [meta]     - Secondary metadata text shown beside the title
   * @param {Array}  bodyNodes  - Array of DOM nodes for the panel body
   * @returns {HTMLElement} The panel element
   */
  function panel(title, meta, bodyNodes) {
    return el("div", { class: "artifact" }, [
      el("div", { class: "artifact-head" }, [
        el("span", { class: "artifact-title", text: title }),
        meta ? el("span", { class: "artifact-meta", text: meta }) : null
      ]),
      el("div", { class: "artifact-body" }, bodyNodes)
    ]);
  }

  /**
   * Creates a preformatted text block with mono styling.
   *
   * @param {string} text  - Content to display
   * @param {string} [cls] - Optional CSS class override (defaults to "artifact-pre")
   * @returns {HTMLElement} A <pre> element
   */
  function pre(text, cls) {
    return el("pre", {
      class: "mono " + (cls || "artifact-pre"),
      text: String(text)
    });
  }

  /**
   * Creates a data table from header strings and row arrays.
   *
   * @param {string[]}   headers - Column header labels
   * @param {Array[]}    rows    - 2D array of cell values
   * @param {string}     [cls]   - Optional CSS class for the table
   * @returns {HTMLElement} A <table> element with <thead> and <tbody>
   */
  function table(headers, rows, cls) {
    var headRow = el("tr", {}, (headers || []).map(function (header) {
      return el("th", { text: String(header) });
    }));

    var bodyRows = (rows || []).map(function (row) {
      return el("tr", {}, row.map(function (cell) {
        return el("td", {
          text: String(cell === undefined || cell === null ? "" : cell)
        });
      }));
    });

    return el("table", { class: "data-table " + (cls || "") }, [
      headers && headers.length ? el("thead", {}, [headRow]) : null,
      el("tbody", {}, bodyRows)
    ]);
  }

  // ── Steganography Rendering ──────────────────────────────────────────────

  /**
   * Renders a steganography lab image onto a scaled canvas, with metadata info.
   *
   * @param {object}  spec  - Pixel specification (w, h, seed, plus data for buildPixels)
   * @param {boolean} alpha - Whether to include an alpha channel
   * @returns {HTMLElement} Wrapper div containing the canvas and info panel
   */
  function stegoImage(spec, alpha) {
    var pixels = CTF.buildPixels(spec);
    var alphaMatrix = alpha ? CTF.buildAlpha(spec) : null;

    // Scale factor: at least 4×, at most 14×, targeting ~560px for the longest side
    var maxDimension = Math.max(spec.w, spec.h);
    var scale = Math.max(4, Math.min(14, Math.floor(560 / maxDimension)));

    var canvas = el("canvas", {
      width: spec.w * scale,
      height: spec.h * scale,
      class: "stego-canvas",
      title: spec.w + "x" + spec.h + " generated lab image"
    });

    var ctx = canvas.getContext("2d");
    var imageData = ctx.createImageData(spec.w, spec.h);

    for (var y = 0; y < spec.h; y++) {
      for (var x = 0; x < spec.w; x++) {
        var pixelIndex = (y * spec.w + x) * 4; // 4 bytes per pixel (RGBA)
        imageData.data[pixelIndex]     = pixels[y][x][0]; // R
        imageData.data[pixelIndex + 1] = pixels[y][x][1]; // G
        imageData.data[pixelIndex + 2] = pixels[y][x][2]; // B
        imageData.data[pixelIndex + 3] = alphaMatrix ? alphaMatrix[y][x] : 255; // A (fully opaque default)
      }
    }

    // draw at 1:1 into an offscreen canvas, then scale up with smoothing off
    var offscreen = document.createElement("canvas");
    offscreen.width = spec.w;
    offscreen.height = spec.h;
    offscreen.getContext("2d").putImageData(imageData, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offscreen, 0, 0, spec.w * scale, spec.h * scale);

    var info = el("div", { class: "stego-info" }, [
      el("div", { class: "kv", text: "dimensions: " + spec.w + " x " + spec.h }),
      el("div", { class: "kv", text: "channels: " + (alphaMatrix ? "RGBA" : "RGB") }),
      el("div", { class: "kv", text: "generator seed: " + spec.seed + " (deterministic, offline)" })
    ]);

    return el("div", { class: "stego-wrap" }, [canvas, info]);
  }

  /**
   * Builds an interactive pixel inspector for a stego image.
   * Lets the user select rows and click individual pixels to see LSB data.
   *
   * @param {object}  spec    - Pixel specification (w, h, seed, etc.)
   * @param {string}  channel - Colour channel for LSB display ("r", "g", or "b")
   * @param {boolean} alpha   - Whether to include alpha channel inspection
   * @returns {HTMLElement} The inspector widget element
   */
  function pixelInspector(spec, channel, alpha) {
    var pixels = CTF.buildPixels(spec);
    var alphaMatrix = alpha ? CTF.buildAlpha(spec) : null;

    /** Maps channel letter to array index: r=0, g=1, b=2 */
    var channelIndex = { r: 0, g: 1, b: 2 }[channel || "r"];

    var container = el("div", { class: "pixel-inspector" });
    var readout = el("div", {
      class: "mono pixel-readout",
      text: "hover or tap a pixel to inspect it"
    });
    var rowsBox = el("div", { class: "pixel-rows" });

    // ── Row selector dropdown ──
    var rowSelect = el("select", { class: "input" });
    for (var rowIdx = 0; rowIdx < spec.h; rowIdx++) {
      rowSelect.appendChild(
        el("option", { value: String(rowIdx), text: "row " + rowIdx })
      );
    }
    rowSelect.addEventListener("change", function () {
      renderRow(parseInt(rowSelect.value, 10));
    });

    /**
     * Renders a single row of pixel buttons and LSB readout.
     * @param {number} rowIdx - Zero-based row index
     */
    function renderRow(rowIdx) {
      rowsBox.textContent = "";
      var cells = [];

      for (var x = 0; x < spec.w; x++) {
        (function (x) {
          var pixelRGB = pixels[rowIdx][x];
          var alphaValue = alphaMatrix ? alphaMatrix[rowIdx][x] : 255;

          var cell = el("button", {
            class: "pixel-cell",
            title: "x=" + x + " y=" + rowIdx +
              " rgb(" + pixelRGB.join(",") + ") a=" + alphaValue,
            onclick: function () {
              readout.textContent =
                "x=" + x + " y=" + rowIdx +
                "  R=" + pixelRGB[0] + " G=" + pixelRGB[1] +
                " B=" + pixelRGB[2] + " A=" + alphaValue +
                "  |  LSB r=" + (pixelRGB[0] & 1) +
                " g=" + (pixelRGB[1] & 1) +
                " b=" + (pixelRGB[2] & 1) +
                " a=" + (alphaValue & 1);
            }
          });

          cell.style.background =
            "rgb(" + pixelRGB[0] + "," + pixelRGB[1] + "," + pixelRGB[2] + ")";
          cells.push(cell);
        })(x);
      }

      rowsBox.appendChild(el("div", { class: "pixel-row" }, cells));

      // LSB bit string for the selected colour channel
      var lsbBits = pixels[rowIdx].map(function (pixelRGB) {
        return String(pixelRGB[channelIndex] & 1);
      }).join("");

      // LSB bit string for the alpha channel (if applicable)
      var alphaBits = alphaMatrix
        ? alphaMatrix[rowIdx].map(function (value) { return String(value & 1); }).join("")
        : "";

      rowsBox.appendChild(el("div", {
        class: "mono lsb-line",
        text: "LSB(" + (channel || "r") + ") row " + rowIdx + ": " + lsbBits
      }));

      if (alphaBits) {
        rowsBox.appendChild(el("div", {
          class: "mono lsb-line",
          text: "LSB(a)      row " + rowIdx + ": " + alphaBits
        }));
      }
    }

    // Render the first row by default
    renderRow(0);

    container.appendChild(
      el("div", { class: "row-picker" }, [
        el("label", { text: "inspect row: " }),
        rowSelect
      ])
    );
    container.appendChild(rowsBox);
    container.appendChild(readout);
    return container;
  }

  // ── Analyst Workbench ────────────────────────────────────────────────────

  /**
   * Builds the analyst workbench: a textarea with encoding/decoding buttons.
   * All operations run purely client-side — nothing is sent anywhere.
   *
   * @param {string} [initialText] - Text to pre-fill in the input area
   * @returns {HTMLElement} The workbench widget element
   */
  function workbench(initialText) {
    var input = el("textarea", {
      class: "input mono workbench-input",
      rows: "3",
      spellcheck: "false"
    });
    input.value = initialText || "";

    var output = el("pre", { class: "mono workbench-output", text: "" });
    var status = el("div", { class: "workbench-status", text: "" });

    /**
     * Creates a click handler that runs a transform function and
     * updates the output/status elements.
     *
     * @param {string}   label - Operation label for status messages
     * @param {Function} fn    - Transform: (inputValue) => resultString
     * @returns {Function} Click handler
     */
    function run(label, fn) {
      return function () {
        try {
          var value = fn(input.value);
          if (value === null || value === undefined) {
            throw new Error("no result");
          }
          output.textContent = String(value);
          status.textContent = label + " ok (" + String(value).length + " chars)";
          status.className = "workbench-status ok";
        } catch (e) {
          output.textContent = "";
          status.textContent = label + " failed: " + (e && e.message ? e.message : e);
          status.className = "workbench-status bad";
        }
      };
    }

    /** Prompts for a Caesar shift value and applies the cipher. */
    function caesarRun() {
      var shift = parseInt(
        prompt("Caesar shift to apply (use a negative number to decode, e.g. -7):", "0") || "0",
        10
      );
      if (isNaN(shift)) return;
      output.textContent = CTF.caesar(input.value, shift);
      status.textContent = "caesar " + shift + " ok";
      status.className = "workbench-status ok";
    }

    /** Prompts for a Vigenère keyword and encrypt/decrypt direction. */
    function vigenereRun() {
      var keyword = prompt("Vigenere keyword:", "GHOST") || "";
      var decrypt = confirm("OK = decrypt, Cancel = encrypt");
      output.textContent = CTF.vigenere(input.value, keyword, decrypt);
      status.textContent = "vigenere " + (decrypt ? "decrypt" : "encrypt") +
        " with '" + keyword + "' ok";
      status.className = "workbench-status ok";
    }

    // ── Workbench buttons ──
    var buttons = el("div", { class: "workbench-buttons" }, [
      el("button", { class: "btn tiny", text: "base64 decode", onclick: run("base64 decode", CTF.b64decodeSafe) }),
      el("button", { class: "btn tiny", text: "base64 encode", onclick: run("base64 encode", CTF.b64encode) }),
      el("button", { class: "btn tiny", text: "hex decode", onclick: run("hex decode", function (v) { return CTF.hexToStr(v); }) }),
      el("button", { class: "btn tiny", text: "hex encode", onclick: run("hex encode", function (v) { return CTF.strToHex(v); }) }),
      el("button", { class: "btn tiny", text: "binary decode", onclick: run("binary decode", CTF.fromBinary) }),
      el("button", { class: "btn tiny", text: "binary encode", onclick: run("binary encode", CTF.toBinary) }),
      el("button", { class: "btn tiny", text: "ascii decode", onclick: run("ascii decode", CTF.fromAsciiList) }),
      el("button", { class: "btn tiny", text: "url decode", onclick: run("url decode", CTF.urlDecode) }),
      el("button", { class: "btn tiny", text: "url encode", onclick: run("url encode", CTF.urlEncode) }),
      el("button", { class: "btn tiny", text: "ROT13", onclick: run("rot13", CTF.rot13) }),
      el("button", { class: "btn tiny", text: "Atbash", onclick: run("atbash", CTF.atbash) }),
      el("button", { class: "btn tiny", text: "Caesar...", onclick: caesarRun }),
      el("button", { class: "btn tiny", text: "Vigenere...", onclick: vigenereRun }),
      el("button", { class: "btn tiny", text: "reverse", onclick: run("reverse", function (v) { return v.split("").reverse().join(""); }) }),
      el("button", { class: "btn tiny", text: "XOR hex key", onclick: run("xor", function (v) {
        var xorKey = prompt("XOR key as text (repeating):", "K9") || "";
        return CTF.toHex(CTF.xorBytes(CTF.utf8Bytes(v), CTF.utf8Bytes(xorKey)));
      }) })
    ]);

    return el("div", { class: "workbench" }, [
      el("div", {
        class: "workbench-head",
        text: "ANALYST WORKBENCH - offline helpers, nothing is sent anywhere"
      }),
      input,
      buttons,
      output,
      status
    ]);
  }
  CTF.workbench = workbench;

  // ── Binary Blob Viewer ───────────────────────────────────────────────────

  /**
   * Renders a hex dump view of a binary blob, including signature scanning
   * and printable string extraction.
   *
   * @param {string} hexString - Hex-encoded blob data
   * @param {object} [opts]        - Display options
   * @param {number} [opts.dumpBytes] - Max bytes to show in the hex dump
   * @param {string} [opts.meta]      - Metadata text for the panel header
   * @returns {HTMLElement} Panel element with hex dump and analysis
   */
  function blobView(hexString, opts) {
    opts = opts || {};

    var bytes = CTF.fromHex(hexString);
    var dump = CTF.hexdump(bytes, { length: opts.dumpBytes || bytes.length });
    var printableRuns = CTF.strings(bytes, 4); // minimum run length of 4
    var signatures = CTF.scanSignatures(bytes);

    var body = [
      el("div", { class: "kv-row" }, [
        el("span", { class: "kv", text: "size: " + bytes.length + " bytes" }),
        el("span", { class: "kv", text: "leading signature: " + (CTF.sniffSignature(bytes) || "none") })
      ]),

      signatures.length
        ? el("div", {
            class: "kv",
            text: "signature scan: " + signatures.map(function (sig) {
              return sig.name + "@0x" + sig.offset.toString(16);
            }).join(", ")
          })
        : null,

      el("div", { class: "sub-head", text: "HEX DUMP" }),
      pre(dump),

      el("div", {
        class: "sub-head",
        text: "PRINTABLE STRINGS (min length 4) - " + printableRuns.length + " runs"
      }),
      pre(
        printableRuns.map(function (str, index) {
          return "[" + index + "] " + str;
        }).join("\n") || "(none)"
      )
    ];

    return panel("BINARY ARTIFACT", opts.meta || "", body);
  }

  // ── Main Artifact Renderer ───────────────────────────────────────────────

  /**
   * Renders the evidence for a challenge into the given host element.
   * Returns an object with optional handles the UI can wire to
   * (e.g. terminal, webLab, imageDataURL).
   *
   * @param {HTMLElement} host      - Container element to render into
   * @param {object}      challenge - Challenge descriptor with a `.data` property
   * @returns {object} Handles map (keys vary by artifact type)
   */
  CTF.renderArtifact = function (host, challenge) {
    host.textContent = "";

    var data = challenge.data || {};
    var handles = {};

    switch (data.artifact) {

      // ── Simple text-based artifacts ──
      case "cipher":
      case "encoded":
      case "hex":
      case "hexdump-inline":
      case "binary":
      case "numbers":
      case "text":
        host.appendChild(
          panel("EVIDENCE", data.meta || "", [pre(data.text)])
        );
        break;

      // ── Hex dump with optional extracted strings ──
      case "hexdump":
        host.appendChild(panel("HEX DUMP", data.meta || "", [
          data.text ? pre(data.text) : null,
          data.strings
            ? el("div", {}, [
                el("div", { class: "sub-head", text: "PRINTABLE STRINGS" }),
                pre(data.strings.map(function (str, index) {
                  return "[" + index + "] " + str;
                }).join("\n"))
              ])
            : null
        ]));
        break;

      // ── Binary blob analysis ──
      case "blob":
        host.appendChild(blobView(data.hex, data));
        break;

      // ── Steganography image with pixel inspector ──
      case "stego-image":
        host.appendChild(panel("GENERATED LAB IMAGE", data.meta || "", [
          stegoImage(data.spec, !!data.alpha),
          pixelInspector(data.spec, data.channel || "r", !!data.alpha),
          data.dumpTitle
            ? el("div", { class: "sub-head", text: data.dumpTitle.toUpperCase() })
            : null,
          data.dump ? pre(data.dump) : null,
          data.lsbDump
            ? el("div", {}, [
                el("div", { class: "sub-head", text: "LSB OF ROW 0" }),
                pre(data.lsbDump)
              ])
            : null
        ]));
        handles.imageDataURL = function () {
          var pixelData = CTF.buildPixels(data.spec);
          return CTF.pixelsToDataURL(
            pixelData,
            data.alpha ? CTF.buildAlpha(data.spec) : null
          );
        };
        break;

      // ── Metadata record ──
      case "metadata":
        host.appendChild(panel("METADATA RECORD", data.meta || "", [
          pre(JSON.stringify(data.meta2, null, 2))
        ]));
        break;

      // ── Tabular data ──
      case "table":
        host.appendChild(
          panel("DATASET", data.meta || "", [table(data.headers, data.rows)])
        );
        break;

      // ── Event timeline ──
      case "timeline":
        host.appendChild(panel("EVENT TIMELINE (arrival order)", data.meta || "", [
          table(
            ["#", "TIMESTAMP", "EVENT"],
            (data.events || []).map(function (event) {
              return [event.id, event.ts, event.text];
            })
          )
        ]));
        break;

      // ── Simulated packet capture ──
      case "packet-log":
        host.appendChild(panel("SIMULATED PACKET CAPTURE", data.meta || "", [
          pre((data.packets || []).map(function (pkt) {
            return "#" + pkt.no +
              "  " + pkt.src + ":" + pkt.sport +
              " -> " + pkt.dst + ":" + pkt.dport +
              "  " + pkt.proto +
              "  [" + pkt.flags + "]" +
              "  len=" + pkt.len +
              (pkt.info ? "  " + pkt.info : "");
          }).join("\n"))
        ]));
        break;

      // ── Multi-section case file ──
      case "case-file":
        host.appendChild(panel(
          "CASE FILE",
          data.meta || "",
          (data.sections || []).map(function (section) {
            return el("div", { class: "case-section" }, [
              el("div", { class: "sub-head", text: section.title }),
              pre(section.lines.join("\n"))
            ]);
          })
        ));
        break;

      // ── Letter grid puzzle ──
      case "grid":
        host.appendChild(panel("LETTER GRID", data.meta || "", [
          pre((data.grid || []).map(function (row, index) {
            return "row " + index + ":  " + row.split("").join(" ");
          }).join("\n")),
          el("div", {
            class: "sub-head",
            text: "MOVES (start at row 0, column 0 - include that first letter)"
          }),
          pre((data.moves || []).map(function (move, index) {
            return (index + 1) + ". " + move;
          }).join("\n"))
        ]));
        break;

      // ── Virtual filesystem with terminal ──
      case "vfs":
        host.appendChild(panel("VIRTUAL LAB FILESYSTEM", data.meta || "", [
          el("div", {
            class: "vfs-note",
            text: "Simulated image. Commands run against an in-memory tree; your machine is never touched."
          })
        ]));
        var terminal = CTF.createTerminal(data.view || {}, host);
        handles.terminal = terminal;
        break;

      // ── Interactive web lab ──
      case "web-lab":
        handles.webLab = CTF.renderWebLab(host, data);
        break;

      // ── SQL injection lab ──
      case "sql-lab":
        handles.sqlLab = CTF.renderSqlLab(host, data);
        break;

      // ── XSS sandbox ──
      case "xss-sandbox":
        handles.xss = CTF.renderXssSandbox(host, data);
        break;

      // ── Source code display ──
      case "code":
        host.appendChild(panel("SOURCE", data.meta || "", [
          pre(data.code, "code-block"),
          data.reference
            ? el("div", { class: "kv", text: "expected behaviour: " + data.reference })
            : null
        ]));
        break;

      // ── Fallback for unknown artifact types ──
      default:
        host.appendChild(
          panel("EVIDENCE", data.meta || "", [
            pre(data.text || JSON.stringify(data, null, 2))
          ])
        );
    }

    // ── Optional substitution table (appended after the main artifact) ──
    if (data.substitution) {
      host.appendChild(panel("SUBSTITUTION TABLE", "plain -> cipher", [
        table(
          ["PLAIN", data.substitution.alphabet.split("")],
          [["CIPHER", data.substitution.key.split("")]]
        )
      ]));
    }

    // ── Analyst workbench (always appended at the bottom) ──
    host.appendChild(workbench(data.text || ""));

    return handles;
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
