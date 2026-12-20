/* ============================================================================
 * generator.js - procedural PRACTICE challenges (offline, template based)
 * ----------------------------------------------------------------------------
 * Builds new challenges from local templates using a seeded PRNG, so the same
 * seed always produces the same practice item. Practice challenges award XP
 * only: they never change the database points total, and their flags are
 * generated on the spot (never reused from the curated set).
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});

  // ── PRNG Utilities ────────────────────────────────────────────────────────

  /**
   * Create a Mulberry32 seeded pseudo-random number generator.
   * Returns a function that produces the next float in [0, 1) on each call.
   *
   * @param {number} seed - Integer seed value.
   * @returns {function(): number} PRNG function returning [0, 1).
   */
  function mulberry32(seed) {
    var state = seed >>> 0;

    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      var temp = Math.imul(state ^ (state >>> 15), 1 | state);
      temp = (temp + Math.imul(temp ^ (temp >>> 7), 61 | temp)) ^ temp;
      return ((temp ^ (temp >>> 14)) >>> 0) / 4294967296; // 4294967296 = 2^32
    };
  }

  /**
   * Generate a random integer between min and max (inclusive).
   *
   * @param {function(): number} rand - PRNG function.
   * @param {number} min - Minimum value (inclusive).
   * @param {number} max - Maximum value (inclusive).
   * @returns {number} Random integer in [min, max].
   */
  function rnd(rand, min, max) {
    return min + Math.floor(rand() * (max - min + 1));
  }

  /**
   * Pick a random element from an array.
   *
   * @param {function(): number} rand - PRNG function.
   * @param {Array} arr - Array to pick from.
   * @returns {*} A randomly selected element.
   */
  function pick(rand, arr) {
    return arr[Math.floor(rand() * arr.length)];
  }

  /**
   * Return a new array with elements shuffled (Fisher-Yates algorithm).
   *
   * @param {function(): number} rand - PRNG function.
   * @param {Array} arr - Array to shuffle.
   * @returns {Array} A new shuffled copy of the array.
   */
  function shuffle(rand, arr) {
    var shuffled = arr.slice();

    for (var i = shuffled.length - 1; i > 0; i--) {
      var swapIndex = Math.floor(rand() * (i + 1));
      var temp = shuffled[i];
      shuffled[i] = shuffled[swapIndex];
      shuffled[swapIndex] = temp;
    }

    return shuffled;
  }

  CTF.mulberry32 = mulberry32;

  // ── Word Lists ────────────────────────────────────────────────────────────

  /** Pool of words used to assemble randomly generated flag strings. */
  var WORDS = [
    "ANALYST", "GHOST", "PACKET", "ARCHIVE", "CIPHER", "BEACON", "TUNNEL", "LEDGER",
    "ORACLE", "VECTOR", "SHARD", "RELAY", "COMPASS", "LANTERN", "MERIDIAN", "SENTINEL",
    "WORKSHOP", "HARBOR", "QUARRY", "THERMOS", "PARCEL", "GARDEN", "MONITOR", "KEYSTONE"
  ];

  /** Shorter keyword pool mixed into flag generation for variety. */
  var KEYWORDS = [
    "GHOST", "NULL", "LAB", "TRACE", "SIGNAL", "PROTOCOL", "ANALYST", "ARCHIVE", "KEY"
  ];

  /**
   * Generate a random flag body string (e.g. "GHOST_CIPHER_RELAY").
   * Words are drawn without replacement from the combined WORDS + KEYWORDS pool.
   *
   * @param {function(): number} rand  - PRNG function.
   * @param {number}             [wordCount] - Number of words to include (default: 2–3).
   * @returns {string} Underscore-separated flag body.
   */
  function flagText(rand, wordCount) {
    var targetCount = wordCount || rnd(rand, 2, 3);
    var parts = [];
    var pool = WORDS.concat(KEYWORDS);

    while (parts.length < targetCount) {
      var word = pick(rand, pool);
      if (parts.indexOf(word) < 0) {
        parts.push(word);
      }
    }

    return parts.join("_");
  }

  // ── Difficulty Configuration ──────────────────────────────────────────────

  /**
   * Map a difficulty label to its scoring/complexity band.
   *
   * @param {string} difficulty - One of "Beginner", "Easy", "Medium", "Hard", or "Expert".
   * @returns {{ points: number, layers: number, hints: number }}
   *   Configuration object with points, encoding layers, and hint count.
   */
  function difficultyBand(difficulty) {
    switch (difficulty) {
      case "Beginner": return { points: 50,  layers: 1, hints: 1 };
      case "Easy":     return { points: 100, layers: 1, hints: 2 };
      case "Medium":   return { points: 200, layers: 2, hints: 2 };
      case "Hard":     return { points: 350, layers: 3, hints: 3 };
      default:         return { points: 600, layers: 4, hints: 4 }; // Expert
    }
  }

  // ── Challenge Templates ───────────────────────────────────────────────────

  /** Registry of category-keyed template functions. */
  var TEMPLATES = {};

  // ── Template: Cryptography ──

  /**
   * Generate a cryptography practice challenge.
   * Randomly selects one cipher type (caesar, vigenere, xor, atbash-chain,
   * or affine) and produces a ciphertext from a generated flag.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Cryptography"] = function (rand, band, difficulty) {
    var kind = pick(rand, ["caesar", "vigenere", "xor", "atbash-chain", "affine"]);
    var plaintext = "FLAG{" + flagText(rand, 2) + "}";
    var concept, artifactText, hints, expects;

    // ── Caesar cipher ──
    if (kind === "caesar") {
      var shift = rnd(rand, 3, 20);
      concept = "Caesar cipher with a single unknown shift";
      artifactText = CTF.caesar(plaintext, shift);
      hints = [
        "A Caesar shift preserves letter positions, so the structure FLAG{...} is still visible in the ciphertext.",
        "The first character 'F' maps to '" + artifactText.charAt(0) +
          "' - the distance between them is the shift.",
        "Apply a shift of -" + shift + " (or +" + (26 - shift) + ") to recover the plaintext."
      ];
      expects = [plaintext, String(shift), "shift " + shift, "-" + shift];
    }

    // ── Vigenère cipher ──
    else if (kind === "vigenere") {
      var key = pick(rand, KEYWORDS);
      concept = "Vigenere with a repeated keyword";
      artifactText = CTF.vigenere(plaintext, key, false);
      hints = [
        "The key repeats, so identical plaintext letters under the same key position give identical ciphertext letters.",
        "You know the plaintext starts with FLAG{ - XOR that knowledge against the ciphertext to recover key letters.",
        "The key is " + key + "; decrypt with it to read the flag."
      ];
      expects = [plaintext, key];
    }

    // ── Single-byte XOR ──
    else if (kind === "xor") {
      var keyByte = rnd(rand, 0x21, 0x7e); // printable ASCII range
      concept = "Single byte XOR";
      artifactText = CTF.toHex(CTF.xorBytes(CTF.utf8Bytes(plaintext), [keyByte]));
      hints = [
        "Single byte XOR: try every key from 0x00 to 0xff and look for printable output.",
        "'F' is 0x46 and the first ciphertext byte is 0x" + artifactText.slice(0, 2) +
          " - their XOR is the key.",
        "The key is 0x" + keyByte.toString(16) + " (" + keyByte + "). XOR again to recover the text."
      ];
      expects = [plaintext, "0x" + keyByte.toString(16), String(keyByte)];
    }

    // ── Atbash + Caesar chain ──
    else if (kind === "atbash-chain") {
      var chainShift = rnd(rand, 2, 12);
      concept = "Atbash followed by a Caesar shift";
      var atbashStep = CTF.atbash(plaintext);
      artifactText = CTF.caesar(atbashStep, chainShift);
      hints = [
        "Two layers: undo the Caesar shift first (shift -" + chainShift + "), then undo Atbash.",
        "Atbash maps A<->Z, B<->Y and is its own inverse.",
        "Reverse order matters: caesar(-" + chainShift + ") then atbash gives the plaintext."
      ];
      expects = [plaintext];
    }

    // ── Affine cipher ──
    else {
      // Only use values of 'a' that are coprime with 26
      var affineMult = pick(rand, [3, 5, 7, 9, 11, 15, 17, 19, 21, 23, 25]);
      var affineShift = rnd(rand, 2, 15);
      concept = "Affine cipher (a=" + affineMult + ", b=" + affineShift + ")";
      artifactText = CTF.affine(plaintext, affineMult, affineShift, false);
      hints = [
        "Affine: C = (a*P + b) mod 26. Decryption needs the modular inverse of a.",
        "a = " + affineMult + ", b = " + affineShift +
          "; find a^-1 mod 26 by testing which value times " + affineMult + " gives 1 mod 26.",
        "Apply P = a^-1 * (C - b) mod 26 to each letter."
      ];
      expects = [plaintext, String(affineMult) + "," + String(affineShift)];
    }

    return {
      title: "Practice: " + concept,
      category: "Cryptography",
      difficulty: difficulty,
      points: band.points,
      objective: "Identify the cipher from structure, recover the key from a known plaintext prefix, and decode.",
      description:
        "Generated practice item. Recover the flag from this ciphertext.\n\n" + artifactText,
      skills: ["Cipher Identification", "Known Plaintext Attack", "Manual Decryption"],
      data: {
        artifact: "cipher",
        text: artifactText,
        meta: "generated practice artifact (seeded, offline)"
      },
      hints: hints.slice(0, 3),
      answer: { expects: expects },
      flag: plaintext,
      explanation: "Concept: " + concept + ". The plaintext is " + plaintext + ".",
      solutionSteps: [
        "Identify the cipher family.",
        "Recover the key.",
        "Decrypt and verify the FLAG{...} shape."
      ]
    };
  };

  // ── Template: Encoding ──

  /**
   * Generate an encoding-chain practice challenge.
   * Applies 1–4 random encoding layers (base64, hex, binary, url, rot13,
   * reversal) to a flag and asks the solver to peel them back.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Encoding"] = function (rand, band, difficulty) {
    var plaintext = "FLAG{" + flagText(rand, 2) + "}";
    var encodingOrder = ["b64", "hex", "binary", "url", "rot13", "reverse"];
    var steps = shuffle(rand, encodingOrder).slice(0, band.layers);

    var current = plaintext;
    var chainDescription = [];

    steps.forEach(function (step) {
      if (step === "b64") {
        current = CTF.b64encode(current);
        chainDescription.push("base64");
      } else if (step === "hex") {
        current = CTF.strToHex(current);
        chainDescription.push("hex");
      } else if (step === "binary") {
        current = CTF.toBinary(current, " ");
        chainDescription.push("binary (space separated)");
      } else if (step === "url") {
        current = CTF.urlEncode(current);
        chainDescription.push("percent encoding");
      } else if (step === "rot13") {
        current = CTF.rot13(current);
        chainDescription.push("ROT13");
      } else {
        current = current.split("").reverse().join("");
        chainDescription.push("string reversal");
      }
    });

    return {
      title: "Practice: " + chainDescription.length + "-layer encoding chain",
      category: "Encoding",
      difficulty: difficulty,
      points: band.points,
      objective: "Recognise each encoding by its character set, then peel the layers in reverse order.",
      description:
        "Generated practice item. Decode every layer to recover the flag.\n\n" + current,
      skills: ["Encoding Recognition", "Layered Decoding", "Character Set Analysis"],
      data: {
        artifact: "encoded",
        text: current,
        meta: "layers applied: " + chainDescription.join(" -> ") +
          " (answer required, list shown only as a hint)"
      },
      hints: [
        "Look at the character set: A-Za-z0-9+/= suggests base64, 0-9A-F suggests hex, " +
          "0/1 with spaces suggests binary, %XX suggests percent encoding.",
        "The chain applied here was: " + chainDescription.join(" -> ") + ". Undo it in reverse order.",
        "Decoded result: " + plaintext
      ],
      answer: { expects: [plaintext] },
      flag: plaintext,
      explanation: "Chain: " + chainDescription.join(" -> ") + ". Peeling it back yields " + plaintext + ".",
      solutionSteps: [
        "Identify the outermost encoding.",
        "Decode it.",
        "Repeat until the FLAG{...} shape appears."
      ]
    };
  };

  // ── Template: Steganography ──

  /**
   * Generate a steganography (LSB extraction) practice challenge.
   * Builds a small pixel grid with a flag hidden in the least-significant
   * bits of one colour channel.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object|null} A challenge descriptor, or null if extraction fails.
   */
  TEMPLATES["Steganography"] = function (rand, band, difficulty) {
    var imageSeed = rnd(rand, 1, 99999);
    var width = rnd(rand, 16, 28);
    var height = rnd(rand, 16, 28);
    var channel = pick(rand, ["r", "g", "b"]);
    var payload = "FLAG{" + flagText(rand, 2) + "}";

    var spec = {
      w: width,
      h: height,
      seed: imageSeed,
      base: [18, 42],
      data: payload,
      channel: channel
    };

    // Build pixels and verify extraction
    var pixels = CTF.buildPixels(spec);
    var extracted = CTF.lsbExtract(pixels, channel, { maxChars: payload.length });

    if (extracted.slice(0, payload.length) !== payload) {
      // fall back to a wider grid so the generated item is always solvable
      spec.w = 32;
      spec.h = 24;
      var fallbackPixels = CTF.buildPixels(spec);
      var fallbackExtracted = CTF.lsbExtract(fallbackPixels, channel, { maxChars: payload.length });

      if (fallbackExtracted.slice(0, payload.length) !== payload) {
        return null;
      }
    }

    return {
      title: "Practice: LSB payload in the " + channel.toUpperCase() + " channel",
      category: "Steganography",
      difficulty: difficulty,
      points: band.points,
      objective: "Read the least significant bits of one colour channel row by row and reassemble the hidden text.",
      description:
        "Generated practice item. A " + spec.w + "x" + spec.h +
        " lab image carries a message in the LSB of the " +
        channel.toUpperCase() + " channel, row major, MSB first inside each byte. " +
        "Use the pixel inspector below.",
      skills: ["LSB Extraction", "Bit Level Reading", "Image Structure"],
      data: {
        artifact: "stego-image",
        spec: spec,
        channel: channel,
        meta: "generated practice image (seed " + imageSeed + ")"
      },
      hints: [
        "Only one channel is modified: read the LSB of " + channel.toUpperCase() +
          " for every pixel, row by row.",
        "Eight bits make one byte, MSB first. The first byte should be 0x46 ('F').",
        "Extracted payload: " + payload
      ],
      answer: { expects: [payload] },
      flag: payload,
      explanation: "LSB of the " + channel.toUpperCase() + " channel spells " + payload + ".",
      solutionSteps: [
        "Inspect pixels row by row.",
        "Collect the LSB of the hinted channel.",
        "Group into bytes MSB first."
      ]
    };
  };

  // ── Template: Digital Forensics ──

  /**
   * Generate a digital forensics (file carving) practice challenge.
   * Embeds a known file signature and a text payload inside a random
   * byte blob, then asks the solver to locate both.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Digital Forensics"] = function (rand, band, difficulty) {
    // Pick a file signature that starts at offset 0 (no internal offset)
    var signature = pick(rand, CTF.SIGNATURES.filter(function (sig) {
      return !sig.offset;
    }));

    // Generate random filler bytes before the signature
    var fillerOffset = rnd(rand, 32, 480);
    var filler = [];
    for (var fillerIdx = 0; fillerIdx < fillerOffset; fillerIdx++) {
      filler.push(rnd(rand, 0x20, 0x7e)); // printable ASCII filler
    }

    // Assemble the blob: filler + signature magic bytes + random padding + payload + trailing random
    var bytes = filler.concat(signature.magic);

    var PADDING_AFTER_SIGNATURE = 96;
    for (var padIdx = 0; padIdx < PADDING_AFTER_SIGNATURE; padIdx++) {
      bytes.push(rnd(rand, 0x00, 0xff));
    }

    var payload = "FLAG{" + flagText(rand, 2) + "}";
    payload.split("").forEach(function (ch) {
      bytes.push(ch.charCodeAt(0));
    });

    var TRAILING_RANDOM_BYTES = 64;
    for (var trailIdx = 0; trailIdx < TRAILING_RANDOM_BYTES; trailIdx++) {
      bytes.push(rnd(rand, 0x00, 0xff));
    }

    // Scan the blob to verify the signature can be found
    var foundSignature = CTF.scanSignatures(bytes).filter(function (hit) {
      return hit.name === signature.name;
    })[0];

    // Run strings extraction on the blob
    var MIN_STRING_LENGTH = 4;
    var stringsResult = CTF.strings(bytes, MIN_STRING_LENGTH);
    var payloadStringIndex = stringsResult.indexOf(payload);

    return {
      title: "Practice: carve " + signature.name + " from a raw blob",
      category: "Digital Forensics",
      difficulty: difficulty,
      points: band.points,
      objective: "Locate a file signature inside unstructured data, report its offset, and carve the embedded text.",
      description:
        "Generated practice item. A raw blob is shown as a hex dump. It contains one recognisable file signature " +
        "buried under random filler, and a printable payload somewhere after it. Report the offset of the signature " +
        "and the payload, comma separated: <offset>,<payload>",
      skills: ["Magic Bytes", "File Carving", "Hex Analysis", "Strings Triage"],
      data: {
        artifact: "hexdump",
        text: CTF.hexdump(bytes, { width: 16 }),
        strings: stringsResult,
        meta: "generated blob, " + bytes.length + " bytes (signature hidden at 0x" +
          foundSignature.offset.toString(16) + ")"
      },
      hints: [
        "Scan the ASCII gutter of the hex dump for the signature bytes of " +
          signature.name + " (" + CTF.toHex(signature.magic) + ").",
        "The printable strings list has " + stringsResult.length + " runs; run index " +
          payloadStringIndex + " is the payload.",
        "Answer: " + foundSignature.offset + "," + payload
      ],
      answer: {
        expects: [
          foundSignature.offset + "," + payload,
          payload,
          String(foundSignature.offset)
        ]
      },
      flag: payload,
      explanation: "The " + signature.name + " signature starts at offset " +
        foundSignature.offset + " and the carved payload is " + payload + ".",
      solutionSteps: [
        "Search for known magic bytes.",
        "Record the offset.",
        "Run strings on the remainder and carve the payload."
      ]
    };
  };

  // ── Template: Networking ──

  /**
   * Generate a networking practice challenge.
   * Randomly selects a sub-type: "subnet" (CIDR arithmetic), "ports"
   * (port-to-service mapping), or "both" (combined).
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Networking"] = function (rand, band, difficulty) {
    var kind = pick(rand, ["subnet", "ports", "both"]);

    // Generate a random private IP in the 10.0.0.0/8 range
    var octet2 = rnd(rand, 0, 255);
    var octet3 = rnd(rand, 0, 255);
    var octet4 = rnd(rand, 1, 254);
    var ipAddress = "10." + octet2 + "." + octet3 + "." + octet4;

    var cidrPrefix = pick(rand, [22, 24, 25, 26, 27, 28]);
    var subnetInfo = CTF.subnet(ipAddress, cidrPrefix);

    // Well-known port/service pairs for the ports sub-challenge
    var portServicePairs = [
      { port: 22,   service: "SSH" },
      { port: 53,   service: "DNS" },
      { port: 443,  service: "HTTPS" },
      { port: 3389, service: "RDP" },
      { port: 25,   service: "SMTP" },
      { port: 8080, service: "HTTP-ALT" },
      { port: 1433, service: "MSSQL" },
      { port: 5432, service: "POSTGRES" }
    ];
    var chosenPorts = shuffle(rand, portServicePairs).slice(0, 4);

    var expects, description, hints, skills, title, objective;

    // ── Sub-type: subnet ──
    if (kind === "subnet") {
      title = "Practice: subnet maths on " + ipAddress + "/" + cidrPrefix;
      objective = "Compute network address, mask, broadcast and usable host count for a CIDR block.";
      description =
        "Generated practice item. For " + ipAddress + "/" + cidrPrefix +
        " report: network address, mask, broadcast address, usable hosts (comma separated).";
      expects = [
        [subnetInfo.network, subnetInfo.mask, subnetInfo.broadcast, String(subnetInfo.usable)].join(","),
        [subnetInfo.network, subnetInfo.mask, subnetInfo.broadcast].join(",")
      ];
      hints = [
        "The mask for /" + cidrPrefix + " is " + subnetInfo.mask +
          "; AND it with the address to get the network.",
        "Broadcast is the network OR the inverted mask. Usable hosts are 2^(32-" +
          cidrPrefix + ") - 2 = " + subnetInfo.usable + ".",
        "Answer: " + subnetInfo.network + "," + subnetInfo.mask + "," +
          subnetInfo.broadcast + "," + subnetInfo.usable
      ];
      skills = ["CIDR Arithmetic", "Address Planning", "Broadcast Reasoning"];
    }

    // ── Sub-type: ports ──
    else if (kind === "ports") {
      title = "Practice: port to service mapping";
      objective = "Map observed destination ports to their well known services.";
      description =
        "Generated practice item. Map these ports to services, comma separated in the order shown: " +
        chosenPorts.map(function (entry) { return entry.port; }).join(", ");
      expects = [
        chosenPorts.map(function (entry) { return entry.service; }).join(",")
      ];
      hints = [
        "Well known ports live in 0-1023; registered ports above that still have conventional services.",
        "Ports shown: " + chosenPorts.map(function (entry) {
          return entry.port + " (" + entry.service + ")";
        }).join(", ") + ".",
        "Answer: " + chosenPorts.map(function (entry) { return entry.service; }).join(",")
      ];
      skills = ["Port Recognition", "Service Mapping", "Traffic Triage"];
    }

    // ── Sub-type: both (subnet + ports) ──
    else {
      var twoChosenPorts = chosenPorts.slice(0, 2);

      title = "Practice: segment mapping plus service identification";
      objective = "Combine CIDR arithmetic with service identification, as an analyst would in one finding.";
      description =
        "Generated practice item. Two questions, separated by a pipe: " +
        "(1) network address and broadcast for " + ipAddress + "/" + cidrPrefix +
        ", (2) the services on ports " +
        twoChosenPorts.map(function (entry) { return entry.port; }).join(" and ") + ".";
      expects = [
        subnetInfo.network + "|" + subnetInfo.broadcast + "|" +
          twoChosenPorts.map(function (entry) { return entry.service; }).join(","),
        subnetInfo.network + "," + subnetInfo.broadcast + "," +
          twoChosenPorts.map(function (entry) { return entry.service; }).join(",")
      ];
      hints = [
        "Part one is pure CIDR arithmetic: mask " + subnetInfo.mask + ".",
        "Part two: " + twoChosenPorts.map(function (entry) {
          return entry.port + " is " + entry.service;
        }).join("; ") + ".",
        "Answer: " + subnetInfo.network + "|" + subnetInfo.broadcast + "|" +
          twoChosenPorts.map(function (entry) { return entry.service; }).join(",")
      ];
      skills = ["CIDR Arithmetic", "Service Mapping", "Multi Concept Reasoning"];
    }

    return {
      title: title,
      category: "Networking",
      difficulty: difficulty,
      points: band.points,
      objective: objective,
      description: description,
      skills: skills,
      data: {
        artifact: "table",
        headers: ["ITEM", "VALUE"],
        rows: kind === "ports"
          ? chosenPorts.map(function (entry) { return [entry.port, "?"]; })
          : [
            ["address", ipAddress],
            ["prefix", "/" + cidrPrefix],
            ["mask", subnetInfo.mask],
            ["network", "?"],
            ["broadcast", "?"],
            ["usable hosts", "?"]
          ],
        meta: "generated practice values (documentation range 10.0.0.0/8 style private space)"
      },
      hints: hints.slice(0, 3),
      answer: { expects: expects },
      flag: expects[0],
      explanation:
        "Computed values: network " + subnetInfo.network +
        ", mask " + subnetInfo.mask +
        ", broadcast " + subnetInfo.broadcast +
        ", usable " + subnetInfo.usable + ".",
      solutionSteps: [
        "Convert the prefix to a mask.",
        "AND / OR to find network and broadcast.",
        "Count usable hosts."
      ]
    };
  };

  // ── Template: Programming ──

  /**
   * Generate a programming practice challenge.
   * Randomly selects one of four function implementations: sumEven,
   * countVowels, maxRun, or fizzCount.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Programming"] = function (rand, band, difficulty) {
    var kind = pick(rand, ["sumEven", "countVowels", "maxRun", "fizzCount"]);
    var name, stub, tests, reference, hintSolution;

    // ── sumEven: sum of even numbers ──
    if (kind === "sumEven") {
      name = "sumEven";
      stub =
        "function sumEven(numbers) {\n" +
        "  // return the sum of every even number in the array\n" +
        "  // empty array -> 0\n" +
        "}\n";
      tests = [
        { call: "sumEven([4, 7, 12, 9, 20])", expect: 36 },
        { call: "sumEven([])", expect: 0 },
        { call: "sumEven([1, 3, 5])", expect: 0 },
        { call: "sumEven([-4, 7, -6])", expect: -10 }
      ];
      reference = "sumEven([4,7,12,9,20]) === 36";
      hintSolution =
        "numbers.filter(function (n) { return n % 2 === 0; })" +
        ".reduce(function (a, b) { return a + b; }, 0)";
    }

    // ── countVowels: count vowels case-insensitively ──
    else if (kind === "countVowels") {
      name = "countVowels";
      stub =
        "function countVowels(text) {\n" +
        "  // count a, e, i, o, u case insensitively\n" +
        "  // '' -> 0\n" +
        "}\n";
      tests = [
        { call: "countVowels('Analyse This')", expect: 4 },
        { call: "countVowels('')", expect: 0 },
        { call: "countVowels('rhythm')", expect: 0 },
        { call: "countVowels('AEIOU')", expect: 5 }
      ];
      reference = "countVowels('Analyse This') === 4";
      hintSolution = "(String(text).toLowerCase().match(/[aeiou]/g) || []).length";
    }

    // ── maxRun: longest strictly increasing run ──
    else if (kind === "maxRun") {
      name = "maxRun";
      stub =
        "function maxRun(numbers) {\n" +
        "  // length of the longest strictly increasing run\n" +
        "  // [1,2,3,1] -> 3 ; [] -> 0 ; [5] -> 1\n" +
        "}\n";
      tests = [
        { call: "maxRun([1, 2, 3, 1])", expect: 3 },
        { call: "maxRun([])", expect: 0 },
        { call: "maxRun([5])", expect: 1 },
        { call: "maxRun([9, 8, 7, 8, 9, 10])", expect: 4 }
      ];
      reference = "maxRun([9,8,7,8,9,10]) === 4";
      hintSolution =
        "var best = 0, cur = 0; " +
        "numbers.forEach(function (n, i) { " +
          "cur = (i && n > numbers[i-1]) ? cur + 1 : 1; " +
          "if (cur > best) best = cur; " +
        "}); return best;";
    }

    // ── fizzCount: count integers divisible by 3 or 5 ──
    else {
      name = "fizzCount";
      stub =
        "function fizzCount(n) {\n" +
        "  // how many integers in 1..n are divisible by 3 or by 5\n" +
        "  // fizzCount(15) -> 7\n" +
        "}\n";
      tests = [
        { call: "fizzCount(15)", expect: 7 },
        { call: "fizzCount(1)", expect: 0 },
        { call: "fizzCount(10)", expect: 5 },
        { call: "fizzCount(30)", expect: 14 }
      ];
      reference = "fizzCount(15) === 7";
      hintSolution =
        "var c = 0; " +
        "for (var i = 1; i <= n; i++) " +
          "if (i % 3 === 0 || i % 5 === 0) c++; " +
        "return c;";
    }

    return {
      title: "Practice: implement " + name,
      category: "Programming",
      difficulty: difficulty,
      points: band.points,
      objective: "Write a function that satisfies every hidden test, including the empty-input edge case.",
      description:
        "Generated practice item. Implement the function below in the code panel and submit it.\n\n" +
        stub +
        "\nYour code runs in a sandboxed Function scope inside this page: no DOM access, no network, no globals.",
      skills: ["Implementation", "Edge Cases", "Local Reasoning"],
      data: {
        artifact: "code",
        code: stub,
        reference: reference,
        meta: "generated practice stub (" + tests.length + " hidden tests)"
      },
      hints: [
        "Handle the empty or minimal input first: " +
          tests[1].call + " must return " + tests[1].expect + ".",
        "Watch the sign of the values and the boundaries of the loop - off by one is the usual failure here.",
        "A working body: " + hintSolution
      ],
      answer: { type: "code", tests: tests, entry: name },
      flag: "PRACTICE:" + name.toUpperCase(),
      explanation:
        "The function " + name + " must satisfy all " + tests.length +
        " tests, including " + tests[1].call + " === " + tests[1].expect + ".",
      solutionSteps: [
        "Read the contract.",
        "Handle empty input.",
        "Implement the rule.",
        "Verify against every test."
      ]
    };
  };

  // ── Template: Linux ──

  /**
   * Generate a Linux filesystem navigation practice challenge.
   * Builds a small in-memory directory tree with a configuration file
   * containing values the solver must locate and report.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Linux"] = function (rand, band, difficulty) {
    var retryLimit = rnd(rand, 2, 64);
    var needle = "PRACTICE_" + CTF.toHex([
      rnd(rand, 0, 255),
      rnd(rand, 0, 255)
    ]).toUpperCase();

    // Build a fictional service configuration file
    var configContent = [
      "# generated practice configuration (fictional service)",
      "listen_port=" + rnd(rand, 1024, 65535),
      "worker_count=" + rnd(rand, 2, 32),
      "retry_limit=" + retryLimit,
      "log_level=info",
      needle + "=confirmed"
    ].join("\n");

    // Simulated shell view for the terminal emulator
    var shellView = {
      user: "analyst",
      groups: ["analyst"],
      start: "/home/analyst",
      hintPath: "/etc/practice/service.conf",
      sudo: []
    };

    // build a small practice tree that does not touch the curated image
    var practiceTree = {
      dir: true, name: "/", owner: "root", group: "root", mode: "0755",
      children: {
        home: {
          dir: true, name: "home", owner: "root", group: "root", mode: "0755",
          children: {
            analyst: {
              dir: true, name: "analyst", owner: "analyst", group: "analyst", mode: "0750",
              children: {
                "readme.txt": {
                  name: "readme.txt",
                  owner: "analyst",
                  group: "analyst",
                  mode: "0644",
                  mtime: "2026-03-01",
                  content: "Practice lab image. Configuration lives under /etc/practice/service.conf.\n"
                }
              }
            }
          }
        },
        etc: {
          dir: true, name: "etc", owner: "root", group: "root", mode: "0755",
          children: {
            practice: {
              dir: true, name: "practice", owner: "root", group: "root", mode: "0755",
              children: {
                "service.conf": {
                  name: "service.conf",
                  owner: "root",
                  group: "root",
                  mode: "0644",
                  mtime: "2026-03-02",
                  content: configContent
                }
              }
            }
          }
        }
      }
    };

    shellView.tree = practiceTree;

    return {
      title: "Practice: read a value out of a lab image",
      category: "Linux",
      difficulty: difficulty,
      points: band.points,
      objective: "Navigate a simulated filesystem, open the right configuration file, and report two values.",
      description:
        "Generated practice item. A simulated lab image is mounted in the terminal below (user: analyst). " +
        "Find the practice service configuration and report retry_limit and the value of " + needle +
        ", comma separated: <retry_limit>,<needle-value>",
      skills: ["Navigation", "Configuration Reading", "Simulated Terminal Use"],
      data: {
        artifact: "vfs",
        view: shellView,
        tree: practiceTree,
        meta: "generated practice image (in-memory only)"
      },
      hints: [
        "ls / then cd etc/practice; the file is service.conf.",
        "cat /etc/practice/service.conf shows retry_limit=" + retryLimit +
          " and a line starting " + needle + ".",
        "Answer: " + retryLimit + ",confirmed"
      ],
      answer: {
        expects: [
          retryLimit + ",confirmed",
          retryLimit + "," + needle,
          String(retryLimit)
        ]
      },
      flag: "PRACTICE:" + needle,
      explanation:
        "The configuration at /etc/practice/service.conf holds retry_limit=" +
        retryLimit + " and " + needle + "=confirmed.",
      solutionSteps: [
        "ls / to orient.",
        "cd etc/practice.",
        "cat service.conf.",
        "Report the two values."
      ]
    };
  };

  // ── Template: Web Security ──

  /**
   * Generate a web security practice challenge.
   * Four kinds: a missing hardening header, a missing session-cookie flag,
   * an injectable query field, and a path-traversal parameter. Every snippet
   * is fictional and inert - nothing here touches a real system.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Web Security"] = function (rand, band, difficulty) {
    var kind = pick(rand, ["headers", "cookie", "sqli", "traversal"]);
    var concept, objective, description, data, hints, expects;
    var flagValue = "FLAG{" + flagText(rand, 2) + "}";
    var disclaimer = "Generated practice item. Fictional lab app - inert evidence, nothing touches a real system.";

    // ── missing hardening header ──
    if (kind === "headers") {
      var headerValues = {
        "Content-Security-Policy": "default-src 'self'",
        "Strict-Transport-Security": "max-age=31536000",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer"
      };
      var headerPool = Object.keys(headerValues);
      var missing = pick(rand, headerPool);
      var presentLines = headerPool
        .filter(function (h) { return h !== missing; })
        .map(function (h) { return h + ": " + headerValues[h]; });
      var noiseLines = shuffle(rand, [
        "Cache-Control: no-store",
        "Content-Type: text/html; charset=utf-8",
        "Server: lab-edge/2.4",
        "Date: Tue, 15 Sep 2026 08:12:44 GMT",
        "Connection: keep-alive",
        "Vary: Accept-Encoding"
      ]).slice(0, rnd(rand, 2, 4));
      var headerLines = ["HTTP/1.1 200 OK"].concat(shuffle(rand, noiseLines.concat(presentLines)));

      concept = "missing response hardening header";
      objective = "Compare a real response against the lab's five-header hardening policy and name what is absent.";
      description =
        disclaimer + "\n\n" +
        "The lab edge should ship all five hardening headers named below. " +
        "This is what it actually returned:\n\n" +
        "Which hardening header is missing? Submit its name.";
      data = {
        artifact: "encoded",
        text: headerLines.join("\n"),
        meta: "simulated response (fictional lab edge)"
      };
      hints = [
        "The five candidates are Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options and Referrer-Policy.",
        "Scan the response for each name in turn - presence is all that matters, values are noise.",
        "Missing header: " + missing
      ];
      expects = [missing];
    }

    // ── missing session-cookie flag ──
    else if (kind === "cookie") {
      var flagPool = ["Secure", "SameSite", "HttpOnly"];
      var missingFlag = pick(rand, flagPool);
      var presentFlags = flagPool.filter(function (f) { return f !== missingFlag; });
      var sid = flagText(rand, 1).toLowerCase() + rnd(rand, 10, 99);
      var cookieLine = "Set-Cookie: sid=" + sid + "; Path=/; " + presentFlags.join("; ");

      concept = "missing session-cookie flag";
      objective = "Check a captured session cookie against the three-flag lab policy and name the missing flag.";
      description =
        disclaimer + "\n\n" +
        "A session cookie captured from the fictional app:\n\n  " + cookieLine + "\n\n" +
        "Lab policy requires all three of HttpOnly, Secure and SameSite on session cookies. " +
        "Which one is missing? Submit the flag name.";
      data = {
        artifact: "encoded",
        text: cookieLine,
        meta: "simulated response header (fictional lab app)"
      };
      hints = [
        "All three candidates are named in the question - check each one against the cookie line.",
        "Flags appear after the Path attribute, separated by semicolons; a flag's value is irrelevant here.",
        "Missing flag: " + missingFlag
      ];
      expects = [missingFlag];
    }

    // ── injectable query field ──
    else if (kind === "sqli") {
      var tableSpec = pick(rand, [
        { table: "users", col: "name", field: "user" },
        { table: "accounts", col: "owner", field: "acct" },
        { table: "sessions", col: "token", field: "sid" }
      ]);
      var snippet =
        "function findRecord(req) {\n" +
        "  const " + tableSpec.field + " = req.query." + tableSpec.field + ";   // taken as-is, no checks\n" +
        "  return db.query(\n" +
        "    \"SELECT * FROM " + tableSpec.table + " WHERE " + tableSpec.col + " = '\" + " +
          tableSpec.field + " + \"'\"\n" +
        "  );\n" +
        "}";

      concept = "injectable query field";
      objective = "Trace a value from the request object into a SQL string and name the variable that reaches it unparameterised.";
      description =
        disclaimer + "\n\n" +
        "Review this endpoint from the fictional lab app (static review only - nothing is executed):\n\n" +
        snippet + "\n\n" +
        "Which variable is concatenated into the SQL string without parameterisation? Submit the variable name.";
      data = {
        artifact: "code",
        code: snippet,
        meta: "static review only - nothing is executed"
      };
      hints = [
        "Parameterised queries bind values through placeholders; this one builds the string with + instead.",
        "Follow the value from the request object into the query - the variable on that path is your answer.",
        "The variable is " + tableSpec.field + " (read from req.query." + tableSpec.field + ")."
      ];
      expects = [tableSpec.field, "req.query." + tableSpec.field];
    }

    // ── path traversal sequence ──
    else {
      var fileName = pick(rand, ["report.pdf", "invoice.txt", "photo.png", "notes.csv"]);
      var reqLines = [
        "GET /download?file=" + fileName + " HTTP/1.1",
        "Host: files.lab.invalid",
        "Referer: https://files.lab.invalid/browse/",
        "Accept: */*"
      ];

      concept = "path traversal sequence";
      objective = "Identify the two-character sequence that escapes a naively joined download directory.";
      description =
        disclaimer + "\n\n" +
        "A download request against the fictional files.lab.invalid service:\n\n  " +
        reqLines.join("\n  ") + "\n\n" +
        "The file parameter is joined onto /var/www/downloads/ with no normalisation. " +
        "Which two-character sequence climbs out of that folder? Submit it.";
      data = {
        artifact: "encoded",
        text: reqLines.join("\n"),
        meta: "simulated request (fictional lab service)"
      };
      hints = [
        "The parent-directory reference in Unix paths is written with two dots - the classic traversal token.",
        "Without normalisation, file=../../etc/passwd would resolve outside /var/www/downloads/.",
        "The sequence is .."
      ];
      expects = ["..", "../", "dotdot", "double dot"];
    }

    return {
      title: "Practice: " + concept,
      category: "Web Security",
      difficulty: difficulty,
      points: band.points,
      objective: objective,
      description: description,
      skills: ["Request/Response Analysis", "Attack-Surface Reasoning", "Secure Configuration"],
      data: data,
      hints: hints.slice(0, 3),
      answer: { expects: expects },
      flag: flagValue,
      explanation:
        "Concept: " + concept + ". The accepted answer is " + expects[0] +
        ". The flag for this item is " + flagValue + ".",
      solutionSteps: [
        "Read the evidence panel carefully.",
        "Compare it against the policy named in the question.",
        "Submit the missing element."
      ]
    };
  };

  // ── Template: Reverse Engineering ──

  /**
   * Generate a reverse-engineering practice challenge.
   * Four kinds: constant-fragment assembly, constant folding with XOR,
   * a numeric letter mapping, and a hand-traced loop. Everything is static
   * analysis - no code is executed for the solver.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["Reverse Engineering"] = function (rand, band, difficulty) {
    var kind = pick(rand, ["fragments", "arith", "lookup", "trace"]);
    var concept, objective, description, data, hints, expects;
    var flagValue = "FLAG{" + flagText(rand, 2) + "}";

    // ── constant-fragment assembly ──
    if (kind === "fragments") {
      var body = flagText(rand, rnd(rand, 2, 3));
      var tokens = ["FL", "AG", "{"];
      body.split("_").forEach(function (word) {
        tokens.push(word, "_");
      });
      tokens.pop(); // drop the trailing underscore
      tokens.push("}");
      var assembled = "FLAG{" + body + "}";
      var fragCode =
        "var PARTS = [\n" +
        tokens.map(function (t) { return "  \"" + t + "\""; }).join(",\n") +
        "\n];\n" +
        "var out = \"\";\n" +
        "for (var i = 0; i < PARTS.length; i++) out += PARTS[i];\n" +
        "// the build prints: out";

      concept = "constant-fragment assembly";
      objective = "Recover the printed value from source that is fully visible - reading is the exercise.";
      description =
        "Generated practice item. Recover the value this lab build script prints. " +
        "Nothing is executed for you; read it.\n\n" + fragCode;
      data = {
        artifact: "code",
        code: fragCode,
        reference: "out equals the assembled flag",
        meta: "readable source, no obfuscation"
      };
      hints = [
        "PARTS is appended in declaration order - no condition reorders or drops anything.",
        "Join the fragments exactly as they appear: FL + AG + { + each word + }.",
        "The printed value is " + assembled
      ];
      expects = [assembled];
      flagValue = assembled;
    }

    // ── constant folding with XOR ──
    else if (kind === "arith") {
      var a = rnd(rand, 3, 12);
      var b = rnd(rand, 3, 12);
      var c = rnd(rand, 5, 60);
      var folded = (a * b + c) ^ b;
      var arithCode =
        "function derive() {\n" +
        "  var a = " + a + ", b = " + b + ", c = " + c + ";\n" +
        "  return (a * b + c) ^ b;\n" +
        "}\n" +
        "// derive() returns?";

      concept = "constant folding with XOR";
      objective = "Evaluate a small expression by hand, respecting operator precedence, without running it.";
      description =
        "Generated practice item. Work out the exact integer this function returns. " +
        "No execution - fold it by hand.\n\n" + arithCode;
      data = {
        artifact: "code",
        code: arithCode,
        reference: "a single integer",
        meta: "static analysis only"
      };
      hints = [
        "Precedence: parentheses first, then * and +, and ^ (bitwise XOR) last.",
        "a * b + c is " + (a * b + c) + "; XOR that with b = " + b + ".",
        "The result is " + folded + "."
      ];
      expects = [String(folded)];
    }

    // ── numeric letter mapping ──
    else if (kind === "lookup") {
      var bodyWords = flagText(rand, 2);
      var phrase = bodyWords.split("_").join(" ");
      var seq = [];
      for (var qi = 0; qi < phrase.length; qi++) {
        seq.push(phrase.charAt(qi) === " " ? 0 : phrase.charCodeAt(qi) - 64);
      }
      var lookupCode =
        "function decode(seq) {\n" +
        "  var out = \"\";\n" +
        "  for (var i = 0; i < seq.length; i++) {\n" +
        "    var n = seq[i];\n" +
        "    out += n === 0 ? \" \" : String.fromCharCode(64 + n);\n" +
        "  }\n" +
        "  return out;\n" +
        "}\n" +
        "decode([" + seq.join(", ") + "]);";

      concept = "numeric letter mapping";
      objective = "Decode a numeric sequence using the A=1..Z=26, space=0 mapping shown in the source.";
      description =
        "Generated practice item. decode() maps A=1 through Z=26 and space=0. " +
        "What string does the call return? Submit the words.\n\n" + lookupCode;
      data = {
        artifact: "code",
        code: lookupCode,
        reference: "a two-word phrase",
        meta: "static analysis only"
      };
      hints = [
        "64 + n for n = 1 produces the character 'A', so the alphabet starts at 1.",
        "The zeros separate the sequence into two words.",
        "The decoded phrase is " + phrase
      ];
      expects = [phrase, "FLAG{" + bodyWords + "}"];
      flagValue = "FLAG{" + bodyWords + "}";
    }

    // ── hand-traced loop ──
    else {
      var traceCode, traceTotal;
      if (pick(rand, ["multiples", "nested"]) === "multiples") {
        var pair = pick(rand, [[3, 5], [4, 6], [2, 7], [3, 8]]);
        var n = rnd(rand, 12, 60);
        traceTotal = 0;
        for (var ti = 1; ti <= n; ti++) {
          if (ti % pair[0] === 0 || ti % pair[1] === 0) traceTotal += ti;
        }
        traceCode =
          "function total(n) {\n" +
          "  var s = 0;\n" +
          "  for (var i = 1; i <= n; i++) {\n" +
          "    if (i % " + pair[0] + " === 0 || i % " + pair[1] + " === 0) s += i;\n" +
          "  }\n" +
          "  return s;\n" +
          "}\n" +
          "// total(" + n + ") returns?";
        concept = "loop trace over multiples";
        hints = [
          "Collect every i in 1.." + n + " divisible by " + pair[0] + " or " + pair[1] + " - numbers divisible by both count once.",
          "Write the matching numbers in a column, then add them.",
          "The result is " + traceTotal + "."
        ];
      } else {
        var ra = rnd(rand, 2, 7);
        var rb = rnd(rand, 2, 7);
        traceTotal = 0;
        for (var xx = 0; xx < ra; xx++) {
          for (var yy = 0; yy < rb; yy++) {
            if ((xx + yy) % 3 === 0) traceTotal++;
          }
        }
        traceCode =
          "function countPairs(a, b) {\n" +
          "  var c = 0;\n" +
          "  for (var x = 0; x < a; x++) {\n" +
          "    for (var y = 0; y < b; y++) {\n" +
          "      if ((x + y) % 3 === 0) c++;\n" +
          "    }\n" +
          "  }\n" +
          "  return c;\n" +
          "}\n" +
          "// countPairs(" + ra + ", " + rb + ") returns?";
        concept = "nested loop trace";
        hints = [
          "x runs from 0 to " + (ra - 1) + " and y from 0 to " + (rb - 1) + " - " + (ra * rb) + " pairs in total.",
          "Count only the pairs whose sum is divisible by 3.",
          "The result is " + traceTotal + "."
        ];
      }

      objective = "Trace a small loop by hand and report the exact value it returns.";
      description =
        "Generated practice item. Trace this code by hand - no execution. " +
        "What does the call return?\n\n" + traceCode;
      data = {
        artifact: "code",
        code: traceCode,
        reference: "a single integer",
        meta: "static analysis only"
      };
      expects = [String(traceTotal)];
    }

    return {
      title: "Practice: " + concept,
      category: "Reverse Engineering",
      difficulty: difficulty,
      points: band.points,
      objective: objective,
      description: description,
      skills: ["Static Analysis", "Source Reading", "Transformation Tracing"],
      data: data,
      hints: hints.slice(0, 3),
      answer: { expects: expects },
      flag: flagValue,
      explanation:
        "Concept: " + concept + ". The accepted answer is " + expects[0] +
        ". The flag for this item is " + flagValue + ".",
      solutionSteps: [
        "Read the code without running it.",
        "Apply the transformation by hand.",
        "Verify the result against the sample."
      ]
    };
  };

  // ── Template: OSINT ──

  /**
   * Generate an OSINT practice challenge.
   * Four kinds: handle-correlation counts, an event timeline lookup, a
   * shared-place footprint, and a missing-platform check. Every identity,
   * handle, date and platform is fictional lab data.
   *
   * @param {function(): number} rand       - PRNG function.
   * @param {{ points: number, layers: number, hints: number }} band - Difficulty band.
   * @param {string}             difficulty - Difficulty label.
   * @returns {Object} A complete challenge descriptor.
   */
  TEMPLATES["OSINT"] = function (rand, band, difficulty) {
    var kind = pick(rand, ["handles", "timeline", "footprint", "platforms"]);
    var concept, objective, description, data, hints, expects;
    var flagValue = "FLAG{" + flagText(rand, 2) + "}";
    var fiction = "Generated practice item. All identities, handles, dates and platforms below are fictional lab data.";

    function pad2(n) {
      return (n < 10 ? "0" : "") + n;
    }

    function fmtDate(d) {
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    var usedHandles = [];
    function makeHandle() {
      var h;
      do {
        h = pick(rand, WORDS).toLowerCase() +
          (rand() < 0.5 ? "_" : "") +
          rnd(rand, 1, 99);
      } while (usedHandles.indexOf(h) >= 0);
      usedHandles.push(h);
      return h;
    }

    // ── handle correlation ──
    if (kind === "handles") {
      var platforms4 = ["nullgram", "devhub", "chatbox", "forumlab"];
      var maxCount = rnd(rand, 3, 4);
      var handleCount = 4 + (band.layers >= 3 ? 1 : 0);
      var rows = [];
      var maxHandle = null;

      for (var hi = 0; hi < handleCount; hi++) {
        var hname = makeHandle();
        var count = hi === 0 ? maxCount : rnd(rand, 1, maxCount - 1);
        if (hi === 0) maxHandle = hname;
        rows.push([
          hname,
          shuffle(rand, platforms4).slice(0, count).join(", "),
          String(count)
        ]);
      }
      rows = shuffle(rand, rows);

      concept = "handle correlation across platforms";
      objective = "Count platform appearances per handle and identify the persona with the widest footprint.";
      description =
        fiction + "\n\n" +
        "Four fictional platforms were scraped. Each row is one persona handle:\n\n" +
        "Which handle appears on the most platforms? Submit it.";
      data = {
        artifact: "table",
        headers: ["HANDLE", "PLATFORMS OBSERVED", "COUNT"],
        rows: rows,
        meta: "scraped from four fictional platforms (simulated)"
      };
      hints = [
        "Count each row's platforms rather than eyeballing the list - one handle clearly leads.",
        "The COUNT column is already there; sort by it mentally.",
        "The widest footprint belongs to " + maxHandle + "."
      ];
      expects = [maxHandle];
    }

    // ── timeline lookup ──
    else if (kind === "timeline") {
      var eventPool = [
        "account created",
        "first post published",
        "profile photo uploaded",
        "handle renamed",
        "password reset email sent",
        "last login recorded",
        "bio updated",
        "two-factor enabled"
      ];
      var eventCount = rnd(rand, 5, 6);
      var chosenEvents = shuffle(rand, eventPool).slice(0, eventCount);
      var cursor = new Date(2026, rnd(rand, 0, 11), rnd(rand, 1, 24));
      var events = [];

      chosenEvents.forEach(function (evtText, idx) {
        if (idx > 0) {
          cursor = new Date(cursor.getTime() + rnd(rand, 1, 12) * 86400000);
        }
        events.push({
          id: "#" + (idx + 1),
          ts: fmtDate(cursor) + " " + pad2(rnd(rand, 7, 21)) + ":" + pad2(rnd(rand, 0, 59)),
          text: evtText
        });
      });

      var target = pick(rand, events);
      var targetDate = target.ts.slice(0, 10);

      concept = "event timeline lookup";
      objective = "Locate one event in a footprint timeline and report the date it occurred.";
      description =
        fiction + "\n\n" +
        "A persona footprint timeline was reconstructed from the fictional platforms. " +
        "Find the event below and report its date (YYYY-MM-DD):\n\n  " + target.text;
      data = {
        artifact: "timeline",
        events: events,
        meta: "persona footprint timeline (fictional)"
      };
      hints = [
        "Search the EVENT column for the quoted text, then read across to TIMESTAMP.",
        "Submit only the date part, formatted YYYY-MM-DD - the time is not needed.",
        "The event happened on " + targetDate + "."
      ];
      expects = [targetDate, target.ts];
    }

    // ── shared-place footprint ──
    else if (kind === "footprint") {
      var places = ["Port Meridian", "Larkspur Bay", "Kestrel Point", "Harborline"];
      var shared = pick(rand, places);
      var posts = [
        "Finally signed the lease in " + shared + " - the ferry schedule beats any commute.",
        "Weekend walk along the " + shared + " waterfront. Bike shop near the docks is excellent.",
        "New office in " + shared + " opens Monday. Coffee situation still unresolved."
      ];
      var postPlatforms = ["nullgram", "devhub", "chatbox"];
      var sections = posts.map(function (postText, idx) {
        return {
          title: "POST " + (idx + 1) + " - " + postPlatforms[idx],
          lines: [postText]
        };
      });

      concept = "shared-place footprint";
      objective = "Correlate three posts from one fictional persona and extract the place they share.";
      description =
        fiction + "\n\n" +
        "Three posts from one fictional persona, recovered from three platforms:\n\n" +
        "Which place appears in all three posts? Submit it.";
      data = {
        artifact: "case-file",
        sections: sections,
        meta: "three posts from one fictional persona"
      };
      hints = [
        "Read each post for a proper noun naming a location - one name repeats.",
        "Similar-sounding places are decoys; only the exact shared name counts.",
        "The shared place is " + shared + "."
      ];
      expects = [shared];
    }

    // ── missing platform ──
    else {
      var universe = ["nullgram", "devhub", "chatbox", "forumlab", "pixelboard"];
      var missingPlatform = pick(rand, universe);
      var observedPlatforms = universe.filter(function (p) {
        return p !== missingPlatform;
      });
      var persona = makeHandle();
      var platformRows = observedPlatforms.map(function (p) {
        var d = new Date(2026, rnd(rand, 0, 11), rnd(rand, 1, 24));
        return [persona, p, fmtDate(d)];
      });
      platformRows = shuffle(rand, platformRows);

      concept = "missing-platform check";
      objective = "Enumerate where a persona was observed and name the one platform where it never appeared.";
      description =
        fiction + "\n\n" +
        "Observations for the persona '" + persona + "' across the lab's five fictional platforms:\n\n" +
        "Which platform was this persona never observed on? Submit it.";
      data = {
        artifact: "table",
        headers: ["HANDLE", "PLATFORM", "FIRST SEEN"],
        rows: platformRows,
        meta: "observation ledger (fictional)"
      };
      hints = [
        "The lab uses five platforms in total: nullgram, devhub, chatbox, forumlab and pixelboard.",
        "List what is in the table, then subtract from the five - exactly one platform is absent.",
        "The persona never appeared on " + missingPlatform + "."
      ];
      expects = [missingPlatform];
    }

    return {
      title: "Practice: " + concept,
      category: "OSINT",
      difficulty: difficulty,
      points: band.points,
      objective: objective,
      description: description,
      skills: ["Footprint Mapping", "Correlation", "Evidence-Based Inference"],
      data: data,
      hints: hints.slice(0, 3),
      answer: { expects: expects },
      flag: flagValue,
      explanation:
        "Concept: " + concept + ". The accepted answer is " + expects[0] +
        ". The flag for this item is " + flagValue + ".",
      solutionSteps: [
        "Scan the evidence for the pattern the question names.",
        "Count or correlate rather than guess.",
        "Submit the entity that matches."
      ]
    };
  };

  // ── Public API ────────────────────────────────────────────────────────────

  CTF.GENERATOR_TEMPLATES = TEMPLATES;
  CTF.GENERATOR_CATEGORIES = Object.keys(TEMPLATES);

  /**
   * Build one procedural challenge.
   *
   * @param {Object}  [opts]            - Generation options.
   * @param {number}  [opts.seed]       - Deterministic seed (defaults to a time-based random).
   * @param {string}  [opts.category]   - Category name (must exist in TEMPLATES).
   * @param {string}  [opts.difficulty] - Difficulty label (Beginner/Easy/Medium/Hard/Expert).
   * @returns {Object|null} A complete challenge descriptor, or null on failure.
   */
  CTF.generateChallenge = function (opts) {
    opts = opts || {};

    var seed = (opts.seed !== undefined)
      ? opts.seed
      : (Date.now() ^ Math.floor(Math.random() * 0xffffffff));

    var rand = mulberry32(
      CTF.hashString ? CTF.hashString("gen:" + seed) : seed >>> 0
    );

    var category = (opts.category && TEMPLATES[opts.category])
      ? opts.category
      : pick(rand, CTF.GENERATOR_CATEGORIES);

    var difficulty = (opts.difficulty && CTF.difficulty(opts.difficulty))
      ? opts.difficulty
      : pick(rand, ["Beginner", "Easy", "Medium", "Hard", "Expert"]);

    var band = difficultyBand(difficulty);

    // Attempt generation up to 8 times (some templates may return null)
    var MAX_ATTEMPTS = 8;
    var challenge = null;

    for (var attempt = 0; attempt < MAX_ATTEMPTS && !challenge; attempt++) {
      try {
        challenge = TEMPLATES[category](rand, band, difficulty);
      } catch (generationError) {
        challenge = null;
      }
    }

    if (!challenge) {
      return null;
    }

    challenge.id = "PRACTICE-" + seed.toString(36).toUpperCase();
    challenge.generated = true;
    challenge.seed = seed;
    challenge.hints = (challenge.hints || []).slice(0, 3); // cap at 3 hints

    return challenge;
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
