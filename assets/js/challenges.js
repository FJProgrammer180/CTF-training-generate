/* ============================================================================
 * challenges.js - core engine of the CTF Analyst Academy
 * ----------------------------------------------------------------------------
 * Everything in here is pure/offline:
 *   - difficulty, XP, category and badge rule tables
 *   - crypto + encoding primitives (Caesar, Vigenere, Atbash, affine, XOR, ...)
 *   - a deterministic image builder (mulberry32) that mirrors the offline
 *     Python generator used to produce assets/js/artifacts.js
 *   - LSB stego embed/extract, hexdump, `strings`, file-signature sniffing
 *   - a sandboxed code runner for the PROGRAMMING / REVERSE categories
 *   - answer normalisation + validation
 *
 * No network access, no external API, no real-world targets.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});

  // ── Constants ──
  var ALPHABET_SIZE = 26;         // number of letters in the English alphabet
  var OTP_SYMBOL_COUNT = 27;      // A-Z plus space
  var MAX_BYTE_VALUE = 0xff;      // 255 — largest unsigned 8-bit value
  var BITS_PER_BYTE = 8;
  var LSB_MASK = 0xfe;            // clears the least-significant bit
  var UINT32_MAX = 4294967296;    // 2^32, used to normalise mulberry32 output
  var ADLER_MOD = 65521;          // largest prime smaller than 2^16 (Adler-32)
  var CRC32_POLY = 0xedb88320;   // reversed CRC-32C polynomial
  var DEFLATE_MAX_BLOCK = 65535;  // maximum stored-block size in raw deflate

  // ── Alphabet look-up strings ──
  var UPPER_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  var LOWER_ALPHABET = "abcdefghijklmnopqrstuvwxyz";

  // ══════════════════════════════════════════════════════════════════════════
  // ── Difficulty / XP / Level Curve ──────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ---------------------------------------------------------------- levels */
  CTF.DIFFICULTIES = [
    { id: "Beginner", label: "BEGINNER", xp: 50,  min: 50,  max: 100,  color: "#5ad1a5" },
    { id: "Easy",     label: "EASY",     xp: 100, min: 100, max: 150,  color: "#63b3ed" },
    { id: "Medium",   label: "MEDIUM",   xp: 200, min: 200, max: 300,  color: "#f6c453" },
    { id: "Hard",     label: "HARD",     xp: 350, min: 350, max: 500,  color: "#f08c4b" },
    { id: "Expert",   label: "EXPERT",   xp: 600, min: 600, max: 1000, color: "#e05c7a" }
  ];

  CTF.BONUS_XP = { firstSolve: 50, noHint: 25, perfectInvestigation: 100 };
  CTF.HINT_PENALTY = [0, 0, 0.1, 0.25]; // index = number of hints used

  /**
   * Look up a difficulty tier by its string id.
   * @param {string} id - One of "Beginner", "Easy", "Medium", "Hard", "Expert".
   * @returns {Object} The matching difficulty descriptor, or "Easy" as fallback.
   */
  function difficulty(id) {
    for (var i = 0; i < CTF.DIFFICULTIES.length; i++) {
      if (CTF.DIFFICULTIES[i].id === id) {
        return CTF.DIFFICULTIES[i];
      }
    }
    return CTF.DIFFICULTIES[1]; // default: "Easy"
  }
  CTF.difficulty = difficulty;

  /**
   * Return the base XP value for a difficulty tier.
   * @param {string} id - Difficulty id.
   * @returns {number} XP value.
   */
  CTF.xpFor = function (id) {
    return difficulty(id).xp;
  };

  /** points actually awarded after hint penalty */
  CTF.awardedPoints = function (challenge, hintsUsed) {
    var penaltyFraction = CTF.HINT_PENALTY[Math.min(hintsUsed || 0, 3)];
    return Math.round(challenge.points * (1 - penaltyFraction));
  };

  /** level curve: level n needs n*250 XP on top of the previous one */
  CTF.levelFromXp = function (xp) {
    var level = 1;
    var xpNeeded = 250;
    var remaining = xp;

    while (remaining >= xpNeeded) {
      remaining -= xpNeeded;
      level += 1;
      xpNeeded = level * 250;
    }

    return { level: level, into: remaining, needed: xpNeeded };
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Categories ─────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* -------------------------------------------------------------- categories */
  CTF.CATEGORIES = [
    { id: "Cryptography",      short: "CRYPTO",    icon: "\u{1F510}", blurb: "Classic and modern cipher reasoning" },
    { id: "Encoding",          short: "ENCODE",    icon: "\u{1F9EC}", blurb: "Representation vs. protection" },
    { id: "Steganography",     short: "STEGO",     icon: "\u{1F5BC}", blurb: "Data hidden inside generated lab images" },
    { id: "Digital Forensics", short: "FORENSICS", icon: "\u{1F575}", blurb: "Artifacts, metadata, hex, timelines" },
    { id: "Networking",        short: "NETWORK",   icon: "\u{1F310}", blurb: "IP math, DNS, ports, simulated packets" },
    { id: "Linux",             short: "LINUX",     icon: "\u{1F427}", blurb: "Virtual filesystem + shell reasoning" },
    { id: "Web Security",      short: "WEB",       icon: "\u{1F6E1}", blurb: "Sandboxed vulnerable-app analysis" },
    { id: "Programming",       short: "CODE",      icon: "\u{1F4BB}", blurb: "Read, fix and reason about code" },
    { id: "Reverse Engineering", short: "REVERSE", icon: "\u{2699}",  blurb: "Trace logic, never run binaries" },
    { id: "OSINT",             short: "OSINT",     icon: "\u{1F50E}", blurb: "100% fictional identities and companies" },
    { id: "Mystery Archive",   short: "MYSTERY",   icon: "\u{1F5C3}", blurb: "Five multi-stage investigation campaigns" }
  ];

  /**
   * Find a category descriptor by its id.
   * @param {string} id - Category id (e.g. "Cryptography").
   * @returns {Object|null} The category object or null if not found.
   */
  CTF.categoryById = function (id) {
    for (var i = 0; i < CTF.CATEGORIES.length; i++) {
      if (CTF.CATEGORIES[i].id === id) {
        return CTF.CATEGORIES[i];
      }
    }
    return null;
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Badges ─────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------------------ badges */
  CTF.BADGES = [
    { id: "FIRST_BLOOD",      name: "First Blood",      icon: "\u{1FA78}", desc: "Solve your very first challenge." },
    { id: "CRYPTO_KID",       name: "Crypto Kid",       icon: "\u{1F510}", desc: "Solve 5 cryptography challenges." },
    { id: "NETWORK_SCOUT",    name: "Network Scout",    icon: "\u{1F310}", desc: "Solve 5 networking challenges." },
    { id: "FORENSIC_DETECTIVE", name: "Forensic Detective", icon: "\u{1F575}", desc: "Solve 5 digital forensics challenges." },
    { id: "LINUX_RANGER",     name: "Linux Ranger",     icon: "\u{1F427}", desc: "Solve 5 Linux challenges." },
    { id: "WEB_ANALYST",      name: "Web Analyst",      icon: "\u{1F6E1}", desc: "Solve 5 web security labs." },
    { id: "STEGO_HUNTER",     name: "Stego Hunter",     icon: "\u{1F5BC}", desc: "Solve 5 steganography challenges." },
    { id: "CODE_SMITH",       name: "Code Smith",       icon: "\u{1F4BB}", desc: "Solve 5 programming challenges." },
    { id: "REVERSE_ADEPT",    name: "Reverse Adept",    icon: "\u{2699}",  desc: "Solve 5 reverse-engineering challenges." },
    { id: "OSINT_TRACKER",    name: "OSINT Tracker",    icon: "\u{1F50E}", desc: "Solve 5 OSINT investigations (fictional data)." },
    { id: "DECODER_RING",     name: "Decoder Ring",     icon: "\u{1F9EC}", desc: "Solve 5 encoding challenges." },
    { id: "CASE_FILE_CLOSER", name: "Case File Closer", icon: "\u{1F5C3}", desc: "Finish your first Mystery Archive campaign." },
    { id: "ARCHIVIST",        name: "Archivist",        icon: "\u{1F3DB}", desc: "Finish all 5 Mystery Archive campaigns." },
    { id: "CTF_VETERAN",      name: "CTF Veteran",      icon: "\u{1F396}", desc: "Solve 25 challenges." },
    { id: "MASTER_ANALYST",   name: "Master Analyst",   icon: "\u{1F451}", desc: "Solve 50 challenges." },
    { id: "NO_HINT",          name: "No Hint Club",     icon: "\u{1F910}", desc: "Solve 10 challenges without using a hint." },
    { id: "PERFECTIONIST",    name: "Perfectionist",    icon: "\u{2728}",  desc: "Land 5 perfect investigations (first try, no hint)." },
    { id: "EXPERT_TRACK",     name: "Expert Track",     icon: "\u{1F525}", desc: "Solve 3 EXPERT challenges." },
    { id: "POLYGLOT",         name: "Polyglot",         icon: "\u{1F308}", desc: "Solve at least one challenge in 8 different categories." },
    { id: "DAILY_ANALYST",    name: "Daily Analyst",    icon: "\u{2600}",  desc: "Complete 3 daily challenges." },
    { id: "NIGHT_OWL",        name: "Night Owl",        icon: "\u{1F319}", desc: "Solve 5 challenges between 00:00 and 05:00 local time." },
    { id: "GENERATOR_ADEPT",  name: "Generator Adept",  icon: "\u{1F3B2}", desc: "Solve 10 procedurally generated practice challenges." }
  ];

  // ══════════════════════════════════════════════════════════════════════════
  // ── Cipher / Text Helpers ──────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------------ text helpers */

  /**
   * Shift a single character within its alphabet by the given amount.
   * Non-alphabetic characters pass through unchanged.
   *
   * @param {string}  char         - Single character to shift.
   * @param {number}  amount       - Number of positions to shift (may be negative).
   * @param {string}  alphabet     - The 26-letter alphabet string (upper or lower).
   * @returns {string} The shifted character.
   */
  function shiftChar(char, amount, alphabet) {
    var index = alphabet.indexOf(char);
    if (index < 0) return char;
    // Modular arithmetic: ((i + shift) % 26 + 26) % 26 handles negative shifts
    return alphabet[((index + amount) % ALPHABET_SIZE + ALPHABET_SIZE) % ALPHABET_SIZE];
  }

  /**
   * Apply a Caesar (shift) cipher to the given text.
   * Each letter is shifted by `shift` positions; non-letters pass through.
   *
   * @param {string} text  - Plaintext or ciphertext.
   * @param {number} shift - Shift amount (positive = right, negative = left).
   * @returns {string} Transformed text.
   */
  CTF.caesar = function (text, shift) {
    return String(text).split("").map(function (char) {
      if (UPPER_ALPHABET.indexOf(char) >= 0) return shiftChar(char, shift, UPPER_ALPHABET);
      if (LOWER_ALPHABET.indexOf(char) >= 0) return shiftChar(char, shift, LOWER_ALPHABET);
      return char;
    }).join("");
  };

  /**
   * ROT13 — a Caesar cipher with a fixed shift of 13.
   * @param {string} text - Input text.
   * @returns {string} ROT13-transformed text.
   */
  CTF.rot13 = function (text) {
    return CTF.caesar(text, 13);
  };

  /**
   * Atbash cipher — mirrors each letter within its alphabet (A↔Z, B↔Y, …).
   *
   * @param {string} text - Input text.
   * @returns {string} Atbash-transformed text.
   */
  CTF.atbash = function (text) {
    return String(text).split("").map(function (char) {
      var upperIndex = UPPER_ALPHABET.indexOf(char);
      if (upperIndex >= 0) {
        return UPPER_ALPHABET[25 - upperIndex]; // 25 = last index in 26-letter alphabet
      }

      var lowerIndex = LOWER_ALPHABET.indexOf(char);
      if (lowerIndex >= 0) {
        return LOWER_ALPHABET[25 - lowerIndex];
      }

      return char;
    }).join("");
  };

  /**
   * Vigenere. The key stream advances ONLY on alphabetic characters, which is
   * the classic textbook behaviour (and what the dataset was generated with).
   *
   * @param {string}  text    - Plaintext or ciphertext.
   * @param {string}  key     - Repeating key word (letters only).
   * @param {boolean} decrypt - If true, reverse the shift to decrypt.
   * @returns {string} Encrypted or decrypted text.
   */
  CTF.vigenere = function (text, key, decrypt) {
    key = String(key).toUpperCase();
    var output = "";
    var keyIndex = 0;

    for (var i = 0; i < text.length; i++) {
      var char = text[i];

      // Determine which alphabet this character belongs to (or null for non-alpha)
      var alphabet = UPPER_ALPHABET.indexOf(char) >= 0
        ? UPPER_ALPHABET
        : (LOWER_ALPHABET.indexOf(char) >= 0 ? LOWER_ALPHABET : null);

      if (!alphabet) {
        output += char;
        continue;
      }

      var keyShift = UPPER_ALPHABET.indexOf(key[keyIndex % key.length]);
      output += shiftChar(char, decrypt ? -keyShift : keyShift, alphabet);
      keyIndex += 1;
    }

    return output;
  };

  /**
   * Affine cipher: E(x) = (a*x + b) mod 26,  D(x) = a_inv * (x - b) mod 26.
   *
   * @param {string}  text    - Uppercase plaintext or ciphertext.
   * @param {number}  a       - Multiplicative key (must be coprime with 26).
   * @param {number}  b       - Additive key (shift).
   * @param {boolean} decrypt - If true, compute the inverse and decrypt.
   * @returns {string} Transformed text (uppercase letters only are affected).
   */
  CTF.affine = function (text, a, b, decrypt) {
    var modularInverse = null;

    if (decrypt) {
      // Find the modular multiplicative inverse of `a` mod 26
      for (var candidate = 0; candidate < ALPHABET_SIZE; candidate++) {
        if ((a * candidate) % ALPHABET_SIZE === 1) {
          modularInverse = candidate;
          break;
        }
      }
      if (modularInverse === null) {
        throw new Error("affine: a is not coprime with 26");
      }
    }

    return String(text).split("").map(function (char) {
      var charIndex = UPPER_ALPHABET.indexOf(char);
      if (charIndex < 0) return char;

      if (decrypt) {
        // D(x) = a_inv * (x - b)  mod 26
        return UPPER_ALPHABET[((modularInverse * (charIndex - b)) % ALPHABET_SIZE + ALPHABET_SIZE) % ALPHABET_SIZE];
      } else {
        // E(x) = (a * x + b)  mod 26
        return UPPER_ALPHABET[(a * charIndex + b) % ALPHABET_SIZE];
      }
    }).join("");
  };

  /**
   * Simple substitution cipher using a character mapping.
   *
   * @param {string} text - Input text.
   * @param {Object} map  - Object mapping single characters to replacements.
   * @returns {string} Substituted text.
   */
  CTF.substitution = function (text, map) {
    return String(text).split("").map(function (char) {
      return Object.prototype.hasOwnProperty.call(map, char) ? map[char] : char;
    }).join("");
  };

  /** one-time-pad style add over "A-Z " (27 symbols) - lab simulation only */
  CTF.otp = function (text, key, decrypt) {
    var OTP_ALPHABET = UPPER_ALPHABET + " "; // 27 symbols: A-Z plus space
    var output = "";

    for (var i = 0; i < text.length; i++) {
      var textPos = OTP_ALPHABET.indexOf(text[i]);
      var keyPos = OTP_ALPHABET.indexOf(key[i % key.length]);

      if (textPos < 0 || keyPos < 0) {
        output += text[i];
        continue;
      }

      // Modular addition (encrypt) or subtraction (decrypt) over 27-symbol set
      var shifted = decrypt ? textPos - keyPos : textPos + keyPos;
      output += OTP_ALPHABET[((shifted) % OTP_SYMBOL_COUNT + OTP_SYMBOL_COUNT) % OTP_SYMBOL_COUNT];
    }

    return output;
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Encoding Helpers (Base64, UTF-8, Hex, Binary, ASCII, URL, XOR) ─────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------- encoding helpers */

  /**
   * Convert a byte array to a Base64 string using the native btoa() function.
   *
   * @param {Uint8Array} bytes - Raw byte values.
   * @returns {string} Base64-encoded string.
   */
  function bytesToB64(bytes) {
    var binaryString = "";
    for (var i = 0; i < bytes.length; i++) {
      binaryString += String.fromCharCode(bytes[i]);
    }
    return root.btoa(binaryString);
  }

  /**
   * Decode a Base64 string into a Uint8Array of bytes.
   *
   * @param {string} encodedString - Base64-encoded input (whitespace is stripped).
   * @returns {Uint8Array} Decoded byte values.
   */
  function b64ToBytes(encodedString) {
    var binaryString = root.atob(String(encodedString).replace(/\s+/g, ""));
    var bytes = new Uint8Array(binaryString.length);
    for (var i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  }

  /**
   * Encode a UTF-8 string to Base64.
   * @param {string} str - Input string.
   * @returns {string} Base64-encoded result.
   */
  CTF.b64encode = function (str) {
    return bytesToB64(utf8Bytes(str));
  };

  /**
   * Decode a Base64 string to a UTF-8 string.
   * @param {string} str - Base64-encoded input.
   * @returns {string} Decoded string.
   */
  CTF.b64decode = function (str) {
    return utf8String(b64ToBytes(str));
  };

  /**
   * Safe Base64 decode that returns null instead of throwing on invalid input.
   * @param {string} str - Base64-encoded input.
   * @returns {string|null} Decoded string, or null on failure.
   */
  CTF.b64decodeSafe = function (str) {
    try {
      return utf8String(b64ToBytes(str));
    } catch (err) {
      return null;
    }
  };

  /**
   * Encode a JavaScript string as a Uint8Array of UTF-8 bytes.
   * Falls back to a manual encoder when TextEncoder is unavailable.
   *
   * @param {string} str - Input string.
   * @returns {Uint8Array} UTF-8 byte sequence.
   */
  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str);
    }

    var bytes = [];
    for (var i = 0; i < str.length; i++) {
      var codePoint = str.charCodeAt(i);

      if (codePoint < 0x80) {
        // 1-byte (ASCII): 0xxxxxxx
        bytes.push(codePoint);
      } else if (codePoint < 0x800) {
        // 2-byte: 110xxxxx 10xxxxxx
        bytes.push(
          0xc0 | (codePoint >> 6),          // leading byte: top 5 bits
          0x80 | (codePoint & 0x3f)          // continuation byte: bottom 6 bits
        );
      } else {
        // 3-byte: 1110xxxx 10xxxxxx 10xxxxxx
        bytes.push(
          0xe0 | (codePoint >> 12),          // leading byte: top 4 bits
          0x80 | ((codePoint >> 6) & 0x3f),  // continuation: middle 6 bits
          0x80 | (codePoint & 0x3f)          // continuation: bottom 6 bits
        );
      }
    }
    return new Uint8Array(bytes);
  }

  /**
   * Decode a Uint8Array of UTF-8 bytes back into a JavaScript string.
   *
   * @param {Uint8Array} bytes - UTF-8 encoded bytes.
   * @returns {string} Decoded string.
   */
  function utf8String(bytes) {
    if (typeof TextDecoder !== "undefined") {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    }

    var str = "";
    for (var i = 0; i < bytes.length; i++) {
      str += String.fromCharCode(bytes[i]);
    }
    return str;
  }

  CTF.utf8Bytes = utf8Bytes;
  CTF.utf8String = utf8String;

  /**
   * Convert a byte array to a hexadecimal string.
   *
   * @param {Uint8Array} bytes - Raw bytes.
   * @param {boolean}    upper - If true, produce uppercase hex digits.
   * @returns {string} Hex string (two chars per byte, no separator).
   */
  CTF.toHex = function (bytes, upper) {
    var hexString = "";
    for (var i = 0; i < bytes.length; i++) {
      var hexByte = (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
      hexString += upper ? hexByte.toUpperCase() : hexByte;
    }
    return hexString;
  };

  /**
   * Parse a hexadecimal string into a Uint8Array of bytes.
   * Non-hex characters are silently stripped.
   *
   * @param {string} hex - Hex-encoded input.
   * @returns {Uint8Array} Parsed bytes.
   */
  CTF.fromHex = function (hex) {
    var cleaned = String(hex).replace(/[^0-9a-fA-F]/g, "");
    // >> 1 divides by 2 (each byte = 2 hex chars)
    var bytes = new Uint8Array(cleaned.length >> 1);
    for (var i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(cleaned.substr(i * 2, 2), 16);
    }
    return bytes;
  };

  /**
   * Convenience: UTF-8 string → hex.
   * @param {string}  str   - Input string.
   * @param {boolean} upper - Uppercase hex digits.
   * @returns {string} Hex-encoded string.
   */
  CTF.strToHex = function (str, upper) {
    return CTF.toHex(utf8Bytes(str), upper);
  };

  /**
   * Convenience: hex → UTF-8 string.
   * @param {string} hex - Hex-encoded input.
   * @returns {string} Decoded string.
   */
  CTF.hexToStr = function (hex) {
    return utf8String(CTF.fromHex(hex));
  };

  /**
   * Encode a string as a space-separated sequence of 8-bit binary octets.
   *
   * @param {string}            str - Input string.
   * @param {string|undefined}  sep - Separator between octets (default: " ").
   * @returns {string} Binary-encoded string.
   */
  CTF.toBinary = function (str, sep) {
    var byteValues = utf8Bytes(str);
    var octets = [];
    for (var i = 0; i < byteValues.length; i++) {
      // Pad to 8 digits: prepend zeros and take the last 8 chars
      octets.push(("00000000" + byteValues[i].toString(2)).slice(-BITS_PER_BYTE));
    }
    return octets.join(sep === undefined ? " " : sep);
  };

  /**
   * Decode a binary string (groups of 8 bits) back to a UTF-8 string.
   *
   * @param {string} binaryStr - Binary-encoded input (e.g. "01001000 01101001").
   * @returns {string} Decoded string.
   */
  CTF.fromBinary = function (binaryStr) {
    var groups = String(binaryStr).match(/[01]{8}/g) || [];
    var bytes = new Uint8Array(groups.length);
    for (var i = 0; i < groups.length; i++) {
      bytes[i] = parseInt(groups[i], 2);
    }
    return utf8String(bytes);
  };

  /**
   * Encode a string as a space-separated list of decimal ASCII/byte values.
   *
   * @param {string} str - Input string.
   * @returns {string} Space-separated decimal values.
   */
  CTF.toAsciiList = function (str) {
    var byteValues = utf8Bytes(str);
    var decimalValues = [];
    for (var i = 0; i < byteValues.length; i++) {
      decimalValues.push(byteValues[i]);
    }
    return decimalValues.join(" ");
  };

  /**
   * Decode a space-separated list of decimal values back to a UTF-8 string.
   *
   * @param {string} str - Space- or otherwise-delimited decimal byte values.
   * @returns {string} Decoded string.
   */
  CTF.fromAsciiList = function (str) {
    var numbers = String(str).match(/\d+/g) || [];
    var bytes = new Uint8Array(numbers.length);
    for (var i = 0; i < numbers.length; i++) {
      bytes[i] = parseInt(numbers[i], 10) & MAX_BYTE_VALUE; // clamp to 0-255
    }
    return utf8String(bytes);
  };

  /**
   * Percent-encode a string (URL encoding), including RFC 3986 reserved chars.
   *
   * @param {string} str - Input string.
   * @returns {string} URL-encoded string.
   */
  CTF.urlEncode = function (str) {
    return encodeURIComponent(String(str)).replace(/[!'()*]/g, function (char) {
      return "%" + char.charCodeAt(0).toString(16).toUpperCase();
    });
  };

  /**
   * Decode a percent-encoded (URL-encoded) string. Returns null on failure.
   *
   * @param {string} str - URL-encoded input.
   * @returns {string|null} Decoded string, or null if malformed.
   */
  CTF.urlDecode = function (str) {
    try {
      return decodeURIComponent(String(str));
    } catch (err) {
      return null;
    }
  };

  /**
   * XOR each byte of `bytes` against a repeating `keyBytes` key.
   *
   * @param {Uint8Array} bytes    - Data to XOR.
   * @param {Uint8Array} keyBytes - Repeating key bytes.
   * @returns {Uint8Array} XOR'd result.
   */
  CTF.xorBytes = function (bytes, keyBytes) {
    var result = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) {
      // XOR data byte with repeating key byte (key wraps via modulo)
      result[i] = bytes[i] ^ keyBytes[i % keyBytes.length];
    }
    return result;
  };

  /**
   * XOR two strings (UTF-8) and return the result as a string.
   *
   * @param {string} text - Input text.
   * @param {string} key  - Repeating key.
   * @returns {string} XOR'd output as a string.
   */
  CTF.xorString = function (text, key) {
    return utf8String(CTF.xorBytes(utf8Bytes(text), utf8Bytes(key)));
  };

  /**
   * XOR two strings and return the result as a hex string.
   *
   * @param {string} text - Input text.
   * @param {string} key  - Repeating key.
   * @returns {string} XOR'd output as hex.
   */
  CTF.xorHex = function (text, key) {
    return CTF.toHex(CTF.xorBytes(utf8Bytes(text), utf8Bytes(key)));
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── PRNG: mulberry32 ──────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------------ mulberry32 */
  /**
   * Create a seeded 32-bit PRNG (mulberry32 algorithm).
   * Returns a function that yields a new pseudo-random float in [0, 1) on each call.
   *
   * @param {number} seed - 32-bit integer seed.
   * @returns {function(): number} PRNG function.
   */
  CTF.mulberry32 = function (seed) {
    var state = seed >>> 0; // ensure unsigned 32-bit

    return function () {
      state = (state + 0x6D2B79F5) >>> 0;             // increment state (golden-ratio-based constant)
      var temp = state;
      temp = Math.imul(temp ^ (temp >>> 15), temp | 1); // mix: xor-shift right 15, multiply
      temp ^= temp + Math.imul(temp ^ (temp >>> 7), temp | 61); // further mixing
      return ((temp ^ (temp >>> 14)) >>> 0) / UINT32_MAX; // normalise to [0, 1)
    };
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Image Builder / Steganography (LSB) ────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* --------------------------------------------------------- image / stego */
  /**
   * Builds a deterministic RGB(A) pixel matrix from a spec.
   * spec: { w, h, seed, base:[lo,hi], channel:"r|g|b", data:"...", deviants:[{x,y,rgb}] }
   * The exact same routine (seeded identically) produced the reference values in
   * artifacts.js, so the app never needs an external image file.
   *
   * @param {Object} spec - Image specification object.
   * @param {number} spec.w        - Width in pixels.
   * @param {number} spec.h        - Height in pixels.
   * @param {number} spec.seed     - PRNG seed for reproducible colours.
   * @param {number[]} spec.base   - [lo, hi] range for random colour values.
   * @param {string}  [spec.channel]  - "r", "g", or "b" — target channel for LSB data.
   * @param {string}  [spec.data]     - Text payload to embed via LSB steganography.
   * @param {Array}   [spec.deviants] - Pixels to override: [{x, y, rgb: [r,g,b]}].
   * @param {number}  [spec.startRow] - Row to begin LSB embedding (default 0).
   * @returns {Array<Array<number[]>>} 2D array of [r, g, b] pixel triplets.
   */
  CTF.buildPixels = function (spec) {
    var rnd = CTF.mulberry32(spec.seed);
    var lo = spec.base[0];
    var hi = spec.base[1];

    // Generate the base pixel grid with random colours in [lo, hi]
    var pixels = [];
    for (var y = 0; y < spec.h; y++) {
      var row = [];
      for (var x = 0; x < spec.w; x++) {
        row.push([
          lo + Math.floor(rnd() * (hi - lo + 1)),
          lo + Math.floor(rnd() * (hi - lo + 1)),
          lo + Math.floor(rnd() * (hi - lo + 1))
        ]);
      }
      pixels.push(row);
    }

    // Override specific pixels with explicit deviant colours
    if (spec.deviants) {
      spec.deviants.forEach(function (deviant) {
        pixels[deviant.y][deviant.x] = [deviant.rgb[0], deviant.rgb[1], deviant.rgb[2]];
      });
    }

    // Embed data as LSB (least-significant bit) in the chosen colour channel
    if (spec.channel && spec.data) {
      var channelIndex = { r: 0, g: 1, b: 2 }[spec.channel];
      var dataBytes = utf8Bytes(spec.data);

      // Expand each byte into 8 individual bits (MSB first)
      var dataBits = [];
      for (var byteIdx = 0; byteIdx < dataBytes.length; byteIdx++) {
        for (var bitPos = 7; bitPos >= 0; bitPos--) {
          dataBits.push((dataBytes[byteIdx] >> bitPos) & 1);
        }
      }

      // Write each bit into the LSB of successive pixel channel values
      var bitIndex = 0;
      var startRow = spec.startRow || 0;
      for (var rowY = startRow; rowY < spec.h && bitIndex < dataBits.length; rowY++) {
        for (var colX = 0; colX < spec.w && bitIndex < dataBits.length; colX++) {
          // Clear LSB (& 0xfe) then set it to the data bit (| bit)
          pixels[rowY][colX][channelIndex] = (pixels[rowY][colX][channelIndex] & LSB_MASK) | dataBits[bitIndex];
          bitIndex++;
        }
      }
    }

    return pixels;
  };

  /**
   * Builds the alpha matrix for a spec: 255 everywhere, with `spec.alphaData`
   * packed LSB-first (MSB-first inside each byte) starting at `spec.alphaRow`.
   * Keeping this next to buildPixels means image + alpha can never drift apart.
   *
   * @param {Object} spec - Image specification (same as buildPixels).
   * @param {string} [spec.alphaData] - Text payload to embed in the alpha channel LSB.
   * @param {number} [spec.alphaRow]  - Row to begin alpha LSB embedding (default 0).
   * @returns {Array<Array<number>>} 2D array of alpha values (0-255).
   */
  CTF.buildAlpha = function (spec) {
    // Initialise every pixel's alpha to fully opaque (255)
    var alphaGrid = [];
    for (var y = 0; y < spec.h; y++) {
      var row = [];
      for (var x = 0; x < spec.w; x++) {
        row.push(255); // fully opaque
      }
      alphaGrid.push(row);
    }

    // Embed alphaData as LSB in the alpha channel
    if (spec.alphaData) {
      var dataBytes = utf8Bytes(spec.alphaData);

      // Expand each byte into 8 bits (MSB first)
      var dataBits = [];
      for (var i = 0; i < dataBytes.length; i++) {
        for (var bitPos = 7; bitPos >= 0; bitPos--) {
          dataBits.push((dataBytes[i] >> bitPos) & 1);
        }
      }

      var startRow = spec.alphaRow || 0;
      var bitIndex = 0;
      for (var rowY = startRow; rowY < spec.h && bitIndex < dataBits.length; rowY++) {
        for (var colX = 0; colX < spec.w && bitIndex < dataBits.length; colX++) {
          // Clear LSB (& 0xfe) then set it to the data bit (| bit)
          alphaGrid[rowY][colX] = (alphaGrid[rowY][colX] & LSB_MASK) | dataBits[bitIndex];
          bitIndex++;
        }
      }
    }

    return alphaGrid;
  };

  /**
   * LSB extract: 1 bit per pixel, MSB-first inside each byte, row-major.
   *
   * @param {Array<Array<number[]>>} pixels  - 2D pixel grid.
   * @param {string}  channel - "r", "g", or "b".
   * @param {Object}  [opts]              - Extraction options.
   * @param {number}  [opts.startRow]     - First row to scan (default 0).
   * @param {number}  [opts.endRow]       - Last row to scan (inclusive; default: last row).
   * @param {number}  [opts.startCol]     - First column to scan (default 0).
   * @param {number}  [opts.endCol]       - Last column to scan (inclusive; default: last column).
   * @param {boolean} [opts.printableOnly] - Stop on the first non-printable character.
   * @param {number}  [opts.maxChars]     - Stop after extracting this many characters.
   * @returns {string} Extracted hidden text.
   */
  CTF.lsbExtract = function (pixels, channel, opts) {
    opts = opts || {};
    var channelIndex = { r: 0, g: 1, b: 2 }[channel];
    var startRow = opts.startRow || 0;
    var endRow = opts.endRow === undefined ? pixels.length - 1 : opts.endRow;
    var startCol = opts.startCol || 0;
    var endCol = opts.endCol === undefined ? pixels[0].length - 1 : opts.endCol;

    var collectedBits = [];
    var extractedText = "";

    for (var y = startRow; y <= endRow && y < pixels.length; y++) {
      for (var x = startCol; x <= endCol && x < pixels[y].length; x++) {
        // Extract the least-significant bit from the target channel
        collectedBits.push(pixels[y][x][channelIndex] & 1);

        // Once we have 8 bits, assemble a character
        if (collectedBits.length === BITS_PER_BYTE) {
          var charCode = parseInt(collectedBits.join(""), 2);
          collectedBits = [];

          // Stop if we hit a non-printable byte (when printableOnly is set)
          if (opts.printableOnly && (charCode < 32 || charCode > 126)) {
            return extractedText;
          }

          extractedText += String.fromCharCode(charCode);

          if (opts.maxChars && extractedText.length >= opts.maxChars) {
            return extractedText;
          }
        }
      }
    }

    return extractedText;
  };

  /**
   * Pack text MSB-first into a byte array (used for the alpha-channel layer).
   * @param {string} text - Text to pack.
   * @returns {Uint8Array} UTF-8 byte array.
   */
  CTF.packBytes = function (text) {
    return utf8Bytes(text);
  };

  /**
   * Unpack bytes into a string of characters.
   *
   * @param {Uint8Array} bytes - Byte array to unpack.
   * @param {number}    [count] - Number of bytes to convert (default: all).
   * @returns {string} Resulting string.
   */
  CTF.unpackBytes = function (bytes, count) {
    var limit = (count === undefined) ? bytes.length : count;
    var output = "";
    for (var i = 0; i < limit; i++) {
      output += String.fromCharCode(bytes[i]);
    }
    return output;
  };

  /**
   * Find pixels that fall outside the expected background colour range.
   *
   * @param {Array<Array<number[]>>} pixels - 2D pixel grid.
   * @param {number[]} base - [lo, hi] expected colour range.
   * @returns {Array<{x: number, y: number, rgb: number[]}>} Deviant pixel descriptors.
   */
  CTF.deviantPixels = function (pixels, base) {
    var lo = base[0];
    var hi = base[1];
    var found = [];

    for (var y = 0; y < pixels.length; y++) {
      for (var x = 0; x < pixels[y].length; x++) {
        var pixel = pixels[y][x];
        var isOutOfRange = pixel.some(function (channelValue) {
          return channelValue < lo || channelValue > hi;
        });
        if (isOutOfRange) {
          found.push({ x: x, y: y, rgb: pixel });
        }
      }
    }

    return found;
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── PNG Encoder (stored deflate, no compression library needed) ────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------------- PNG writer */

  /**
   * Pre-computed CRC-32 look-up table (256 entries).
   * Uses the standard reversed polynomial 0xEDB88320.
   */
  var CRC_TABLE = (function () {
    var table = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var crc = n;
      for (var bit = 0; bit < BITS_PER_BYTE; bit++) {
        // If lowest bit is set: XOR with the reversed polynomial, then shift right
        // Otherwise: just shift right
        crc = crc & 1 ? CRC32_POLY ^ (crc >>> 1) : crc >>> 1;
      }
      table[n] = crc;
    }
    return table;
  })();

  /**
   * Compute the CRC-32 checksum of a byte array.
   *
   * @param {Uint8Array} bytes - Input bytes.
   * @returns {number} Unsigned 32-bit CRC value.
   */
  function crc32(bytes) {
    var crc = -1; // initial value: 0xFFFFFFFF (as signed)
    for (var i = 0; i < bytes.length; i++) {
      // XOR the bottom byte of the CRC with the data byte,
      // use that as a table index, then shift the CRC right by 8
      crc = CRC_TABLE[(crc ^ bytes[i]) & MAX_BYTE_VALUE] ^ (crc >>> 8);
    }
    return (crc ^ -1) >>> 0; // final XOR and coerce to unsigned
  }

  /**
   * Compute the Adler-32 checksum of a byte array.
   *
   * @param {Uint8Array} bytes - Input bytes.
   * @returns {number} Unsigned 32-bit Adler-32 value.
   */
  function adler32(bytes) {
    var sumA = 1; // running sum of bytes + 1
    var sumB = 0; // running sum of all sumA values

    for (var i = 0; i < bytes.length; i++) {
      sumA = (sumA + bytes[i]) % ADLER_MOD;
      sumB = (sumB + sumA) % ADLER_MOD;
    }

    // Adler-32 = (sumB << 16) | sumA
    return ((sumB << 16) | sumA) >>> 0;
  }

  /**
   * Encode a 32-bit integer as a 4-byte big-endian array.
   *
   * @param {number} n - 32-bit integer.
   * @returns {number[]} Four bytes, most-significant first.
   */
  function be32(n) {
    return [
      (n >>> 24) & 255,
      (n >>> 16) & 255,
      (n >>> 8)  & 255,
       n         & 255
    ];
  }

  /**
   * Encode RGBA/RGB pixels to PNG bytes using *stored* deflate blocks.
   *
   * @param {Array<Array<number[]>>} pixels - 2D pixel grid ([r, g, b] per pixel).
   * @param {number} width   - Image width.
   * @param {number} height  - Image height.
   * @param {Array<Array<number>>} [alpha] - Optional 2D alpha grid.
   * @returns {Uint8Array} Complete PNG file as bytes.
   */
  CTF.encodePNG = function (pixels, width, height, alpha) {
    var channelCount = alpha ? 4 : 3; // RGBA vs RGB

    // Build the raw scanline data: one filter byte (0 = None) per row,
    // then the pixel channel values
    var rawData = new Uint8Array(height * (1 + width * channelCount));
    var offset = 0;
    for (var y = 0; y < height; y++) {
      rawData[offset++] = 0; // filter type: None
      for (var x = 0; x < width; x++) {
        rawData[offset++] = pixels[y][x][0]; // R
        rawData[offset++] = pixels[y][x][1]; // G
        rawData[offset++] = pixels[y][x][2]; // B
        if (alpha) {
          rawData[offset++] = alpha[y][x];   // A
        }
      }
    }

    // Wrap raw data in zlib stored (uncompressed) deflate blocks
    var deflateBlocks = [];
    deflateBlocks.push(0x78, 0x01); // zlib header: CMF=0x78 (deflate, 32K window), FLG=0x01

    for (var i = 0; i < rawData.length; i += DEFLATE_MAX_BLOCK) {
      var blockSlice = rawData.subarray(i, Math.min(i + DEFLATE_MAX_BLOCK, rawData.length));
      var isLastBlock = (i + DEFLATE_MAX_BLOCK >= rawData.length);

      // Stored block header: BFINAL(1 byte), LEN(2 bytes LE), NLEN(2 bytes LE)
      deflateBlocks.push(
        isLastBlock ? 1 : 0,
        blockSlice.length & 255,
        (blockSlice.length >> 8) & 255,
        (~blockSlice.length) & 255,         // one's complement of length (low byte)
        ((~blockSlice.length) >> 8) & 255   // one's complement of length (high byte)
      );

      for (var j = 0; j < blockSlice.length; j++) {
        deflateBlocks.push(blockSlice[j]);
      }
    }

    // Append the Adler-32 checksum of the uncompressed data (big-endian)
    var checksum = adler32(rawData);
    deflateBlocks.push(
      (checksum >>> 24) & 255,
      (checksum >>> 16) & 255,
      (checksum >>> 8)  & 255,
       checksum         & 255
    );

    // Build IHDR chunk data
    var colorType = alpha ? 6 : 2; // 6 = RGBA, 2 = RGB
    var ihdrData = be32(width).concat(be32(height), [
      8,          // bit depth
      colorType,  // colour type
      0,          // compression method (deflate)
      0,          // filter method (adaptive)
      0           // interlace method (none)
    ]);

    // PNG signature (8 magic bytes)
    var pngBytes = [137, 80, 78, 71, 13, 10, 26, 10];

    /**
     * Append a PNG chunk: length(4) + type(4) + data(N) + CRC(4).
     * @param {string} tag  - 4-character chunk type (e.g. "IHDR").
     * @param {number[]} data - Chunk payload bytes.
     */
    function pushChunk(tag, data) {
      pngBytes = pngBytes.concat(be32(data.length));

      var tagBytes = utf8Bytes(tag);
      pngBytes = pngBytes.concat(Array.prototype.slice.call(tagBytes));
      pngBytes = pngBytes.concat(data);

      // CRC covers the tag + data (not the length prefix)
      var crcInput = new Uint8Array(tagBytes.length + data.length);
      crcInput.set(tagBytes, 0);
      crcInput.set(new Uint8Array(data), tagBytes.length);
      pngBytes = pngBytes.concat(be32(crc32(crcInput)));
    }

    pushChunk("IHDR", ihdrData);
    pushChunk("IDAT", deflateBlocks);
    pushChunk("IEND", []);

    return new Uint8Array(pngBytes);
  };

  /**
   * Convert a pixel grid (and optional alpha grid) to a data:image/png;base64 URL.
   *
   * @param {Array<Array<number[]>>} pixels - 2D pixel grid.
   * @param {Array<Array<number>>}  [alpha] - Optional 2D alpha grid.
   * @returns {string} Data URL for the PNG image.
   */
  CTF.pixelsToDataURL = function (pixels, alpha) {
    var height = pixels.length;
    var width = pixels[0].length;
    var pngBytes = CTF.encodePNG(pixels, width, height, alpha);

    var binaryString = "";
    for (var i = 0; i < pngBytes.length; i++) {
      binaryString += String.fromCharCode(pngBytes[i]);
    }

    return "data:image/png;base64," + root.btoa(binaryString);
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Forensic Helpers (hexdump, strings, file signatures) ───────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------ forensic helpers */

  /**
   * Produce a classic hexdump of the given bytes, with offsets, hex, and ASCII.
   *
   * @param {Uint8Array} bytes - Data to dump.
   * @param {Object}  [opts]        - Display options.
   * @param {number}  [opts.width]  - Bytes per line (default 16).
   * @param {number}  [opts.start]  - Byte offset to begin dumping (default 0).
   * @param {number}  [opts.length] - Maximum number of bytes to dump.
   * @returns {string} Multi-line hexdump string.
   */
  CTF.hexdump = function (bytes, opts) {
    opts = opts || {};
    var bytesPerLine = opts.width || 16;
    var startOffset = opts.start || 0;
    var endOffset = opts.length
      ? Math.min(bytes.length, startOffset + opts.length)
      : bytes.length;

    var lines = [];

    for (var offset = startOffset; offset < endOffset; offset += bytesPerLine) {
      var hexParts = [];
      var asciiPart = "";

      for (var col = 0; col < bytesPerLine; col++) {
        if (offset + col < endOffset) {
          var byteVal = bytes[offset + col];
          hexParts.push(("0" + byteVal.toString(16)).slice(-2));
          // Printable ASCII range: 32 (space) to 126 (~)
          asciiPart += (byteVal >= 32 && byteVal < 127)
            ? String.fromCharCode(byteVal)
            : ".";
        } else {
          hexParts.push("  ");
          asciiPart += " ";
        }
      }

      // Classic format: 8 hex bytes, double-space gap, 8 more hex bytes
      var hexStr = hexParts.slice(0, 8).join(" ") + "  " + hexParts.slice(8).join(" ");
      var addressStr = ("00000000" + offset.toString(16)).slice(-8);
      lines.push(addressStr + "  " + hexStr + "  |" + asciiPart + "|");
    }

    return lines.join("\n");
  };

  /**
   * Extract printable ASCII strings of a minimum length from a byte stream
   * (emulates the Unix `strings` command).
   *
   * @param {Uint8Array} bytes  - Binary data to scan.
   * @param {number}     [minLen] - Minimum string length to report (default 4).
   * @returns {string[]} Array of extracted strings.
   */
  CTF.strings = function (bytes, minLen) {
    minLen = minLen || 4;
    var results = [];
    var currentRun = "";

    for (var i = 0; i < bytes.length; i++) {
      var byteVal = bytes[i];

      // Printable ASCII range: 32 (space) to 126 (~)
      if (byteVal >= 32 && byteVal < 127) {
        currentRun += String.fromCharCode(byteVal);
      } else {
        if (currentRun.length >= minLen) {
          results.push(currentRun);
        }
        currentRun = "";
      }
    }

    // Don't forget a trailing run
    if (currentRun.length >= minLen) {
      results.push(currentRun);
    }

    return results;
  };

  /**
   * Table of well-known file signatures (magic bytes) for format detection.
   * Each entry has: name, magic byte sequence, and optional byte offset.
   */
  CTF.SIGNATURES = [
    { name: "PNG",          magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    { name: "JPEG",         magic: [0xff, 0xd8, 0xff] },
    { name: "GIF87a",       magic: [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] },
    { name: "GIF89a",       magic: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] },
    { name: "PDF",          magic: [0x25, 0x50, 0x44, 0x46] },
    { name: "ZIP",          magic: [0x50, 0x4b, 0x03, 0x04] },
    { name: "GZIP",         magic: [0x1f, 0x8b] },
    { name: "ELF",          magic: [0x7f, 0x45, 0x4c, 0x46] },
    { name: "BMP",          magic: [0x42, 0x4d] },
    { name: "RAR",          magic: [0x52, 0x61, 0x72, 0x21] },
    { name: "7Z",           magic: [0x37, 0x7a, 0xbc, 0xaf] },
    { name: "TAR (ustar)",  magic: [0x75, 0x73, 0x74, 0x61, 0x72], offset: 257 }
  ];

  /**
   * Identify the file format by checking magic bytes at the start of a byte stream.
   *
   * @param {Uint8Array} bytes - File data (at least the first few bytes).
   * @returns {string|null} Format name (e.g. "PNG"), or null if unrecognised.
   */
  CTF.sniffSignature = function (bytes) {
    for (var i = 0; i < CTF.SIGNATURES.length; i++) {
      var sig = CTF.SIGNATURES[i];
      var sigOffset = sig.offset || 0;
      var matched = true;

      for (var j = 0; j < sig.magic.length; j++) {
        if (bytes[sigOffset + j] !== sig.magic[j]) {
          matched = false;
          break;
        }
      }

      if (matched) return sig.name;
    }
    return null;
  };

  /**
   * Scan the entire byte stream for every occurrence of every known signature,
   * returning all hits with their byte offsets.
   *
   * @param {Uint8Array} bytes - Binary data to scan.
   * @returns {Array<{name: string, offset: number}>} Sorted by offset.
   */
  /** every signature found anywhere in the blob, with offsets */
  CTF.scanSignatures = function (bytes) {
    var hits = [];

    CTF.SIGNATURES.forEach(function (sig) {
      for (var i = 0; i + sig.magic.length <= bytes.length; i++) {
        var matched = true;
        for (var j = 0; j < sig.magic.length; j++) {
          if (bytes[i + j] !== sig.magic[j]) {
            matched = false;
            break;
          }
        }
        if (matched) {
          hits.push({ name: sig.name, offset: i });
        }
      }
    });

    return hits.sort(function (hitA, hitB) {
      return hitA.offset - hitB.offset;
    });
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── IP / Networking Maths ─────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* -------------------------------------------------------------- IP maths */

  /**
   * Convert a dotted-quad IPv4 string to a 32-bit unsigned integer.
   *
   * @param {string} ip - IPv4 address (e.g. "192.168.1.1").
   * @returns {number} Unsigned 32-bit integer.
   */
  CTF.ipToInt = function (ip) {
    return ip.split(".").reduce(function (accumulator, octetStr) {
      // Shift accumulator left by 8 bits (×256) and add the next octet
      return (accumulator * 256) + (parseInt(octetStr, 10) & 255);
    }, 0) >>> 0; // coerce to unsigned
  };

  /**
   * Convert a 32-bit unsigned integer to a dotted-quad IPv4 string.
   *
   * @param {number} n - Unsigned 32-bit integer.
   * @returns {string} Dotted-quad IPv4 address.
   */
  CTF.intToIp = function (n) {
    return [
      (n >>> 24) & 255,
      (n >>> 16) & 255,
      (n >>> 8)  & 255,
       n         & 255
    ].join(".");
  };

  /**
   * Calculate subnet details for an IP address and CIDR prefix length.
   *
   * @param {string} ip   - IPv4 address.
   * @param {number} cidr - Prefix length (0-32).
   * @returns {Object} Subnet descriptor (network, broadcast, mask, usable hosts, etc.).
   */
  CTF.subnet = function (ip, cidr) {
    cidr = parseInt(cidr, 10);

    // Build the subnet mask: set top `cidr` bits to 1
    // 0xffffffff = all 32 bits set
    var mask = cidr === 0 ? 0 : (0xffffffff << (32 - cidr)) >>> 0;

    var networkAddr = (CTF.ipToInt(ip) & mask) >>> 0;
    var broadcastAddr = (networkAddr | (~mask >>> 0)) >>> 0;
    var totalAddresses = broadcastAddr - networkAddr + 1;

    // /31 = point-to-point (2 usable), /32 = single host (1 usable)
    var usableHosts;
    if (cidr >= 31) {
      usableHosts = cidr === 31 ? 2 : 1;
    } else {
      usableHosts = Math.max(totalAddresses - 2, 0); // subtract network + broadcast
    }

    return {
      ip: ip,
      cidr: cidr,
      mask: CTF.intToIp(mask),
      wildcard: CTF.intToIp((~mask) >>> 0),
      network: CTF.intToIp(networkAddr),
      broadcast: CTF.intToIp(broadcastAddr),
      total: totalAddresses,
      usable: usableHosts,
      firstHost: CTF.intToIp(cidr < 31 ? networkAddr + 1 : networkAddr),
      lastHost: CTF.intToIp(cidr < 31 ? broadcastAddr - 1 : broadcastAddr),
      classOf: CTF.ipClass(ip),
      kind: CTF.ipKind(ip)
    };
  };

  /**
   * Determine the classful class (A-E) of an IPv4 address.
   *
   * @param {string} ip - IPv4 address.
   * @returns {string} "A", "B", "C", "D", or "E".
   */
  CTF.ipClass = function (ip) {
    var firstOctet = parseInt(ip.split(".")[0], 10);
    if (firstOctet < 128) return "A";
    if (firstOctet < 192) return "B";
    if (firstOctet < 224) return "C";
    if (firstOctet < 240) return "D";
    return "E";
  };

  /**
   * Coarse address classification used by the NETWORKING labs.
   * Directed-broadcast detection (last octet .255 / .0) assumes the common
   * classful-style /8, /16 or /24 view the lab dataset is written against.
   *
   * @param {string} ip - IPv4 address.
   * @returns {string} Classification label (e.g. "PRIVATE", "PUBLIC", "BROADCAST").
   */
  CTF.ipKind = function (ip) {
    var octets = ip.split(".").map(function (octetStr) {
      return parseInt(octetStr, 10);
    });
    var ipInt = CTF.ipToInt(ip);

    // 255.255.255.255 — limited broadcast
    if (ipInt === 0xffffffff) return "BROADCAST";

    // 127.x.x.x — loopback
    if (octets[0] === 127) return "LOOPBACK";

    // 0.x.x.x — "this" network
    if (octets[0] === 0) return "THIS-NETWORK";

    // 224-239 — multicast
    if (octets[0] >= 224 && octets[0] <= 239) return "MULTICAST";

    // 240+ — reserved (future use)
    if (octets[0] >= 240) return "RESERVED";

    // 169.254.x.x — link-local (APIPA)
    if (octets[0] === 169 && octets[1] === 254) return "LINK-LOCAL";

    // RFC 1918 private ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
    var isPrivate =
      octets[0] === 10 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168);

    // Last octet .255 — classful directed broadcast
    if (octets[3] === 255) return "BROADCAST";

    if (isPrivate) return "PRIVATE";

    // Last octet .0 — network address (classful assumption)
    if (octets[3] === 0) return "NETWORK";

    return "PUBLIC";
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Sandboxed Code Runner ─────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* --------------------------------------------------------- code sandbox */
  /**
   * Runs learner-submitted JavaScript in a frozen, capability-free scope.
   * Used by PROGRAMMING / REVERSE labs only. No DOM, no network, no timers.
   *
   * @param {string} code   - Learner-submitted JavaScript source.
   * @param {Object} [opts] - Reserved for future options.
   * @returns {{ logs: string[], result: *, error: string|null, output: string }}
   *          Execution result containing console logs, return value, and any error.
   */
  CTF.runCode = function (code, opts) {
    opts = opts || {};
    var logs = [];

    // Capture all console methods into the logs array
    var sandboxConsole = {
      log:   function () { logs.push(Array.prototype.map.call(arguments, formatValue).join(" ")); },
      info:  function () { logs.push(Array.prototype.map.call(arguments, formatValue).join(" ")); },
      warn:  function () { logs.push(Array.prototype.map.call(arguments, formatValue).join(" ")); },
      error: function () { logs.push(Array.prototype.map.call(arguments, formatValue).join(" ")); }
    };

    /**
     * Format a value for console output: objects → JSON, everything else → String.
     * @param {*} value - Value to format.
     * @returns {string} String representation.
     */
    function formatValue(value) {
      try {
        return typeof value === "object" && value !== null
          ? JSON.stringify(value)
          : String(value);
      } catch (err) {
        return String(value);
      }
    }

    var result;
    var error = null;

    try {
      // The outer function is deliberately sloppy so it may shadow `eval` and
      // `arguments`; the learner's code then runs inside a strict inner scope.
      // Nothing here is a security boundary - it is a training sandbox that
      // blocks the obvious globals so a mistake cannot touch the page.
      var factory = new Function(
        "console", "window", "document", "globalThis", "self", "fetch", "require", "process",
        "XMLHttpRequest", "localStorage", "setTimeout", "setInterval", "importScripts", "eval", "arguments",
        "return (function () {\"use strict\";\nvar __result;\n" + code +
        "\n;return typeof __result !== 'undefined' ? __result : undefined;\n})();"
      );

      var blocked = undefined; // all dangerous globals are shadowed with undefined
      result = factory(
        sandboxConsole,
        blocked, blocked, blocked, blocked, blocked, blocked,
        blocked, blocked, blocked, blocked, blocked, blocked, blocked, blocked
      );
    } catch (execError) {
      error = execError && execError.message ? String(execError.message) : String(execError);
    }

    return {
      logs: logs,
      result: result,
      error: error,
      output: formatValue(result)
    };
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Answer Matching / Validation ──────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------- answer matching */

  /**
   * Normalise a string for forgiving answer comparison:
   * strip zero-width spaces, collapse whitespace/underscores/hyphens,
   * remove quotes, and uppercase everything.
   *
   * @param {string} str - Raw answer string.
   * @returns {string} Normalised string.
   */
  CTF.normalize = function (str) {
    return String(str === undefined || str === null ? "" : str)
      .replace(/\u200b/g, "")       // strip zero-width spaces
      .replace(/[\s_\-]+/g, "")     // collapse whitespace, underscores, hyphens
      .replace(/[`'"]/g, "")        // strip quotes
      .toUpperCase();
  };

  /**
   * Check whether a learner's raw answer matches a challenge's expected answer.
   *
   * @param {Object} challenge - Challenge descriptor (must have .answer and optionally .flag).
   * @param {string} rawAnswer - The learner's submitted answer.
   * @returns {boolean} True if the answer is correct.
   */
  CTF.checkAnswer = function (challenge, rawAnswer) {
    var rule = challenge.answer || {};
    var given = String(rawAnswer === undefined ? "" : rawAnswer);

    // Code challenges use the sandboxed runner
    if (rule.type === "code") {
      return checkCode(challenge, given);
    }

    var expected = rule.expects;
    if (typeof expected === "function") {
      expected = expected(challenge);
    }

    var isCorrect;
    if (Array.isArray(expected)) {
      isCorrect = expected.some(function (alternative) {
        return matches(rule, alternative, given);
      });
    } else {
      isCorrect = matches(rule, expected, given);
    }

    if (isCorrect) return true;

    // Some artifacts ask for an intermediate value (a plaintext sentence, an
    // ordered evidence list, an offset...). The challenge flag is always an
    // acceptable answer too, so a learner who jumped straight to the flag is
    // still credited.
    if (!rule.regex && challenge.flag && matches(rule, challenge.flag, given)) {
      return true;
    }

    return false;
  };

  /**
   * Test whether a given answer matches a single expected value,
   * according to the matching rule (regex, caseSensitive, strict, or forgiving).
   *
   * @param {Object} rule     - Matching rule from the challenge's answer descriptor.
   * @param {string} expected - One acceptable expected value.
   * @param {string} given    - The learner's answer.
   * @returns {boolean} True if they match.
   */
  function matches(rule, expected, given) {
    if (expected === undefined || expected === null) return false;

    var expectedStr = String(expected);

    // Regex-based matching
    if (rule.regex) {
      return new RegExp(rule.regex, rule.regexFlags || "i").test(given.trim());
    }

    // Exact case-sensitive comparison
    if (rule.caseSensitive) {
      return given.trim() === expectedStr.trim();
    }

    // Strict normalised comparison
    if (rule.strict) {
      return CTF.normalize(given) === CTF.normalize(expectedStr);
    }

    // Default: forgiving comparison + optional containment of the flag token
    var normGiven = CTF.normalize(given);
    var normExpected = CTF.normalize(expectedStr);

    if (normGiven === normExpected) return true;

    if (rule.contains && normExpected.length >= 4 && normGiven.indexOf(normExpected) >= 0) {
      return true;
    }

    return false;
  }

  /**
   * Validate a code-type challenge by running the learner's code against test cases.
   *
   * @param {Object} challenge - Challenge descriptor with answer.tests.
   * @param {string} code      - Learner-submitted JavaScript source.
   * @returns {boolean} True if all test cases pass.
   */
  function checkCode(challenge, code) {
    var rule = challenge.answer || {};
    var testCases = rule.tests || [];

    if (!testCases.length) return false;

    for (var i = 0; i < testCases.length; i++) {
      var execResult = CTF.runCode(code + "\n__result = (" + testCases[i].call + ");");

      if (execResult.error) return false;

      var actualOutput = typeof execResult.result === "object"
        ? JSON.stringify(execResult.result)
        : String(execResult.result);

      if (actualOutput !== String(testCases[i].expect)) return false;
    }

    return true;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── Challenge Registry ────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /* ------------------------------------------------------------- registry */

  /** Master array of all registered challenge descriptors. */
  CTF.DB = [];

  /**
   * Register one or more challenge descriptors into the global database.
   * Ensures default values for hints, skills, and data.
   *
   * @param {Object|Object[]} list - A single challenge or an array of challenges.
   */
  CTF.register = function (list) {
    (Array.isArray(list) ? list : [list]).forEach(function (challenge) {
      challenge.hints = challenge.hints || [];
      challenge.skills = challenge.skills || [];
      challenge.data = challenge.data || {};
      CTF.DB.push(challenge);
    });
  };

  /**
   * Look up a challenge by its unique id.
   *
   * @param {string} id - Challenge id.
   * @returns {Object|null} The challenge descriptor, or null if not found.
   */
  CTF.byId = function (id) {
    for (var i = 0; i < CTF.DB.length; i++) {
      if (CTF.DB[i].id === id) return CTF.DB[i];
    }
    return null;
  };

  /**
   * Compute summary statistics across all registered challenges.
   *
   * @returns {{ total: number, byCategory: Object, byDifficulty: Object, points: number }}
   */
  CTF.stats = function () {
    var byCategory = {};
    var byDifficulty = {};
    var totalPoints = 0;

    CTF.DB.forEach(function (challenge) {
      byCategory[challenge.category] = (byCategory[challenge.category] || 0) + 1;
      byDifficulty[challenge.difficulty] = (byDifficulty[challenge.difficulty] || 0) + 1;
      totalPoints += challenge.points;
    });

    return {
      total: CTF.DB.length,
      byCategory: byCategory,
      byDifficulty: byDifficulty,
      points: totalPoints
    };
  };

})(typeof globalThis !== "undefined" ? globalThis : window);
