/* minimal DOM shim so the app can be smoke-tested headlessly in node */
"use strict";

// ── ClassList Helper ──────────────────────────────────────────────────────────

/**
 * Create a classList-like object for the given DOM node.
 * Mirrors the browser's DOMTokenList API (add, remove, toggle, contains).
 * @param {object} node - The shim node that owns this classList.
 * @returns {object} A classList-compatible object backed by a Set.
 */
function makeClassList(node) {
  return {
    _set: new Set(),

    /**
     * Add a CSS class name to the set and sync to className.
     * @param {string} className - Class to add.
     */
    add: function (className) {
      this._set.add(className);
      sync();
    },

    /**
     * Remove a CSS class name from the set and sync to className.
     * @param {string} className - Class to remove.
     */
    remove: function (className) {
      this._set.delete(className);
      sync();
    },

    /**
     * Toggle a CSS class name. If `force` is provided, add or remove
     * accordingly; otherwise invert the current state.
     * @param {string} className - Class to toggle.
     * @param {boolean} [force] - If defined, forces add (true) or remove (false).
     * @returns {boolean} Whether the class is present after toggling.
     */
    toggle: function (className, force) {
      if (force === undefined) {
        force = !this._set.has(className);
      }

      if (force) {
        this._set.add(className);
      } else {
        this._set.delete(className);
      }

      sync();
      return force;
    },

    /**
     * Check whether a CSS class is present.
     * @param {string} className - Class to check.
     * @returns {boolean} True if the class is in the set.
     */
    contains: function (className) {
      return this._set.has(className);
    }
  };

  /** Sync the internal Set back to the node's className string. */
  function sync() {
    node.className = [...node.classList._set].join(" ");
  }
}

// ── Node Factory ──────────────────────────────────────────────────────────────

/** Auto-incrementing unique ID counter for shim nodes. */
let idCounter = 0;

/**
 * Create a minimal shim DOM element node that mirrors the browser Element API.
 * Supports tag name, attributes, children, events, classList, textContent,
 * innerHTML (getter only — setter throws for safety), and canvas stubs.
 *
 * @param {string} [tag="div"] - The HTML tag name for the element.
 * @returns {object} A shim node with common DOM properties and methods.
 */
function makeNode(tag) {
  const normalizedTag = String(tag || "div").toUpperCase();

  const node = {
    tagName: normalizedTag,
    nodeName: normalizedTag,
    nodeType: 1, // ELEMENT_NODE
    _uid: ++idCounter,
    children: [],
    childNodes: [],
    parentNode: null,
    attributes: {},

    style: {
      setProperty(property, value) {
        this[property] = value;
      },
      removeProperty(property) {
        delete this[property];
      }
    },

    value: "",
    files: [],
    _listeners: {},
    firstChild: null,

    get firstElementChild() {
      return this.children[0] || null;
    },

    scrollTop: 0,
    scrollHeight: 0,

    // ── Child manipulation ────────────────────────────────────────────────

    /**
     * Append a child node.
     * @param {object} child - The node to append.
     * @returns {object} The appended child.
     */
    appendChild(child) {
      if (!child) {
        throw new Error("appendChild(null) on " + node.tagName);
      }
      child.parentNode = node;
      node.children.push(child);
      node.childNodes.push(child);
      node.firstChild = node.children[0];
      return child;
    },

    /**
     * Remove a child node.
     * @param {object} child - The node to remove.
     * @returns {object} The removed child.
     */
    removeChild(child) {
      const index = node.children.indexOf(child);
      if (index >= 0) {
        node.children.splice(index, 1);
        node.childNodes.splice(index, 1);
        child.parentNode = null;
      }
      node.firstChild = node.children[0] || null;
      return child;
    },

    /**
     * Insert a node before a reference child (simplified — just appends).
     * @param {object} child - The node to insert.
     * @returns {object} The inserted child.
     */
    insertBefore(child) {
      return node.appendChild(child);
    },

    // ── Attribute access ──────────────────────────────────────────────────

    /**
     * Set an attribute on this node.
     * @param {string} name - Attribute name.
     * @param {*} value - Attribute value (coerced to string).
     */
    setAttribute(name, value) {
      node.attributes[name] = String(value);
      if (name === "class") {
        node.className = String(value);
      }
      if (name === "id") {
        node.id = String(value);
      }
    },

    /**
     * Get an attribute value by name.
     * @param {string} name - Attribute name.
     * @returns {string|null} The attribute value, or null if not set.
     */
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(node.attributes, name)
        ? node.attributes[name]
        : null;
    },

    /**
     * Remove an attribute by name.
     * @param {string} name - Attribute name.
     */
    removeAttribute(name) {
      delete node.attributes[name];
    },

    // ── Event handling ────────────────────────────────────────────────────

    /**
     * Register an event listener.
     * @param {string} type - Event type (e.g. "click").
     * @param {Function} fn - Handler function.
     */
    addEventListener(type, fn) {
      (node._listeners[type] = node._listeners[type] || []).push(fn);
    },

    /** No-op: event listener removal is not tracked in this shim. */
    removeEventListener() { },

    /**
     * Dispatch a synthetic event to all registered listeners.
     * @param {object} ev - Event-like object with at least a `type` property.
     * @returns {boolean} Always returns true.
     */
    dispatchEvent(ev) {
      const listeners = node._listeners[ev.type] || [];
      listeners.forEach((fn) => fn.call(node, ev));
      return true;
    },

    /** Simulate a click by dispatching a synthetic click event. */
    click() {
      node.dispatchEvent({
        type: "click",
        target: node,
        preventDefault() { }
      });
    },

    // ── No-op stubs for methods the app may call ──────────────────────────

    focus() { },
    blur() { },
    select() { },
    scrollIntoView() { },

    // ── Query / traversal ─────────────────────────────────────────────────

    /**
     * Find the first descendant matching a CSS selector.
     * @param {string} selector - Simple CSS selector.
     * @returns {object|null} Matching node or null.
     */
    querySelector(selector) {
      return findAll(node, selector)[0] || null;
    },

    /**
     * Find all descendants matching a CSS selector.
     * @param {string} selector - Simple CSS selector.
     * @returns {object[]} Array of matching nodes.
     */
    querySelectorAll(selector) {
      return findAll(node, selector);
    },

    /**
     * Find all descendants with the given tag name.
     * @param {string} tagName - HTML tag name (case-insensitive).
     * @returns {object[]} Array of matching nodes.
     */
    getElementsByTagName(tagName) {
      return findAll(node, tagName.toLowerCase());
    },

    /**
     * Check whether this node is an ancestor of (or the same as) `other`.
     * @param {object} other - Node to test.
     * @returns {boolean} True if this node contains `other`.
     */
    contains(other) {
      let current = other;
      while (current) {
        if (current === node) return true;
        current = current.parentNode;
      }
      return false;
    },

    /**
     * Create a shallow clone of this node (children are not copied).
     * @returns {object} A new node with the same tag name.
     */
    cloneNode() {
      return makeNode(node.tagName);
    },

    /**
     * Return a stub bounding rectangle (fixed dimensions for testing).
     * @returns {{ top: number, left: number, width: number, height: number }}
     */
    getBoundingClientRect() {
      return {
        top: 0,
        left: 0,
        width: 800,  // default stub width
        height: 40   // default stub height
      };
    }
  };

  // ── className / classList binding ───────────────────────────────────────

  node.classList = makeClassList(node);

  Object.defineProperty(node, "className", {
    get() {
      return node._className || "";
    },
    set(value) {
      node._className = String(value);
      node.classList._set = new Set(
        String(value).split(/\s+/).filter(Boolean)
      );
      node.attributes.class = String(value);
    }
  });

  // ── textContent property ───────────────────────────────────────────────

  Object.defineProperty(node, "textContent", {
    get() {
      if (node._text !== undefined) return node._text;
      return node.children.map((child) => child.textContent).join("");
    },
    set(value) {
      node._text = String(value);
      node.children = [];
      node.childNodes = [];
      node.firstChild = null;
    }
  });

  // ── innerHTML property (setter throws for safety) ──────────────────────

  Object.defineProperty(node, "innerHTML", {
    get() {
      return node._html || "";
    },
    set(v) { throw new Error("SAFETY: innerHTML assignment attempted in shim (value: " + String(v).slice(0, 60) + ")"); }
  });

  // ── Canvas-specific stubs ──────────────────────────────────────────────

  if (node.tagName === "CANVAS") {
    node.width = 300;   // default canvas width
    node.height = 150;  // default canvas height

    /**
     * Return a stub 2D rendering context with no-op drawing methods.
     * @returns {object} A minimal CanvasRenderingContext2D-like object.
     */
    node.getContext = function () {
      return {
        imageSmoothingEnabled: true,

        /**
         * Create stub image data with the specified dimensions.
         * @param {number} width  - Image width in pixels.
         * @param {number} height - Image height in pixels.
         * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
         */
        createImageData(width, height) {
          const channels = 4; // RGBA
          return {
            width: width,
            height: height,
            data: new Uint8ClampedArray(width * height * channels)
          };
        },

        /**
         * Return stub image data for the requested region.
         * @param {number} x      - X offset.
         * @param {number} y      - Y offset.
         * @param {number} width  - Region width.
         * @param {number} height - Region height.
         * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
         */
        getImageData(x, y, width, height) {
          const channels = 4; // RGBA
          return {
            width: width,
            height: height,
            data: new Uint8ClampedArray(width * height * channels)
          };
        },

        // No-op drawing stubs
        putImageData() { },
        drawImage() { },
        fillRect() { },
        clearRect() { },
        beginPath() { },
        fill() { }
      };
    };

    /**
     * Return a stub data URL.
     * @returns {string} A minimal base64-encoded PNG data URL.
     */
    node.toDataURL = function () {
      return "data:image/png;base64,AAAA";
    };
  }

  return node;
}

// ── Text Node Factory ─────────────────────────────────────────────────────────

/**
 * Create a minimal text node (nodeType 3).
 * @param {string} content - The text content.
 * @returns {object} A shim text node.
 */
function makeText(content) {
  return {
    nodeType: 3, // TEXT_NODE
    textContent: String(content),
    parentNode: null,
    children: [],
    childNodes: []
  };
}

// ── Selector Matching ─────────────────────────────────────────────────────────

/**
 * Test whether a shim node matches a simple CSS selector.
 * Supports: `.className`, `#id`, `[attr]`, `[attr=value]`, and tag name.
 *
 * @param {object} node     - The shim node to test.
 * @param {string} selector - A simple CSS selector string.
 * @returns {boolean} True if the node matches the selector.
 */
function matches(node, selector) {
  selector = selector.trim();

  // Class selector: .someClass
  if (selector.startsWith(".")) {
    return (node.className || "").split(/\s+/).includes(selector.slice(1));
  }

  // ID selector: #someId
  if (selector.startsWith("#")) {
    return node.id === selector.slice(1) || node.attributes.id === selector.slice(1);
  }

  // Attribute selector: [attr] or [attr=value]
  if (selector.startsWith("[")) {
    const attrMatch = /^\[([a-zA-Z-]+)(?:=["']?([^\]"']*?)["']?)?\]$/.exec(selector);
    if (!attrMatch) return false;

    const attrValue = node.getAttribute(attrMatch[1]);
    return attrMatch[2] === undefined
      ? attrValue !== null
      : attrValue === attrMatch[2];
  }

  // Tag name selector (e.g. "div", "button")
  return node.tagName === selector.toUpperCase();
}

/**
 * Recursively find all descendant nodes matching any of the comma-separated
 * selectors within `selectorGroup`.
 *
 * @param {object} root          - The root node to search under.
 * @param {string} selectorGroup - One or more comma-separated simple selectors.
 * @returns {object[]} Array of matching descendant nodes.
 */
function findAll(root, selectorGroup) {
  const selectors = String(selectorGroup)
    .split(",")
    .map((s) => s.trim());

  const results = [];

  (function walk(parentNode) {
    (parentNode.children || []).forEach((child) => {
      if (selectors.some((sel) => matches(child, sel))) {
        results.push(child);
      }
      walk(child);
    });
  })(root);

  return results;
}

// ── Document ──────────────────────────────────────────────────────────────────

/**
 * Registry of lazily-created stub nodes, keyed by selector string.
 * Ensures repeated querySelector calls for unknown selectors return the
 * same stable node reference.
 * @type {Object<string, object>}
 */
const registry = {};

/**
 * Return a cached stub node for the given selector, creating one if needed.
 * Used by document.querySelector to provide stable detached stubs for
 * selectors that don't match anything in the body.
 *
 * @param {string} selector - A simple CSS selector (e.g. "#myId" or ".myClass").
 * @returns {object} A shim node representing the selector.
 */
function ensure(selector) {
  if (registry[selector]) return registry[selector];

  const node = makeNode("div");

  if (selector.startsWith("#")) {
    node.id = selector.slice(1);
  } else {
    node.className = selector.replace(/^\./, "");
  }

  registry[selector] = node;
  return node;
}

const body = makeNode("body");

/** The global shim document object, mimicking the browser `document` API. */
const document = {
  readyState: "complete",
  body,
  documentElement: makeNode("html"),
  head: makeNode("head"),

  // ── Element creation ──────────────────────────────────────────────────

  createElement: makeNode,

  /**
   * Create an element with a namespace (namespace is ignored in this shim).
   * @param {string} _namespace - Ignored namespace URI.
   * @param {string} tagName   - The HTML tag name.
   * @returns {object} A new shim node.
   */
  createElementNS: (_namespace, tagName) => makeNode(tagName),

  createTextNode: makeText,

  /**
   * Create a document fragment (implemented as a generic node).
   * @returns {object} A shim node with tag "FRAGMENT".
   */
  createDocumentFragment() {
    const fragment = makeNode("fragment");
    return fragment;
  },

  // ── Querying ──────────────────────────────────────────────────────────

  /**
   * Find a node by its id attribute.
   * @param {string} id - The element ID (without '#').
   * @returns {object|null} The matching node or null.
   */
  getElementById(id) {
    return registry["#" + id] || findAll(body, "#" + id)[0] || null;
  },

  /**
   * Find the first node matching the given selector. Falls back to the
   * registry (or creates a stable stub) for unknown selectors so that
   * application code can proceed without null checks.
   *
   * @param {string} selector - A simple CSS selector.
   * @returns {object} A matching node (never null — returns a stub if needed).
   */
  querySelector(selector) {
    const inBody = findAll(body, selector)[0];
    if (inBody) return inBody;

    if (registry[selector]) return registry[selector];

    // unknown selector: hand back a stable detached stub so app code can proceed
    return ensure(selector);
  },

  /**
   * Find all nodes matching the given selector. Special-cases ".nav-btn"
   * to return a set of pre-built navigation buttons for testing.
   *
   * @param {string} selector - A simple CSS selector.
   * @returns {object[]} Array of matching nodes.
   */
  querySelectorAll(selector) {
    const found = findAll(body, selector);
    if (found.length) return found;

    // Special case: generate stub nav buttons for the academy UI
    if (selector === ".nav-btn") {
      const navViews = [
        "dashboard",
        "challenges",
        "campaigns",
        "practice",
        "badges",
        "progress",
        "about"
      ];

      return navViews.map((viewName) => {
        const button = makeNode("button");
        button.setAttribute("data-view", viewName);
        button.classList.add("nav-btn");
        registry["nav:" + viewName] = button;
        return button;
      });
    }

    return [];
  },

  /** No-op: event listener registration on document is ignored. */
  addEventListener() { },

  /**
   * Stub for document.execCommand (deprecated but sometimes used).
   * @returns {boolean} Always true.
   */
  execCommand() {
    return true;
  },

  title: "CTF Analyst Academy"
};

// ── localStorage Shim ─────────────────────────────────────────────────────────

/** In-memory key-value store backing the localStorage shim. */
const store = {};

/** A minimal shim of the browser's localStorage API. */
const localStorage = {
  /**
   * @param {string} key
   * @returns {string|null} The stored value, or null if not found.
   */
  getItem: (key) => (
    Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null
  ),

  /**
   * @param {string} key
   * @param {*} value - Coerced to string.
   */
  setItem: (key, value) => {
    store[key] = String(value);
  },

  /** @param {string} key */
  removeItem: (key) => {
    delete store[key];
  },

  /** Remove all entries from the store. */
  clear: () => {
    Object.keys(store).forEach((key) => delete store[key]);
  },

  /**
   * @param {number} index
   * @returns {string|null} The key at the given index, or null.
   */
  key: (index) => Object.keys(store)[index] || null,

  /** @returns {number} Number of stored entries. */
  get length() {
    return Object.keys(store).length;
  }
};

// ── Global Shim Installation ──────────────────────────────────────────────────

/** Dialog response defaults used by confirm() and prompt() stubs. */
const dialogs = { confirm: true, promptValue: "0" };

global.window = global;
global.self = global;
global.document = document;
global.localStorage = localStorage;

try {
  Object.defineProperty(global, "navigator", {
    value: {
      clipboard: {
        writeText: function () {
          return Promise.resolve();
        }
      },
      userAgent: "node-shim"
    },
    configurable: true,
    writable: true
  });
} catch (e) {
  /* node exposes a getter-only navigator; app code guards for clipboard anyway */
}

global.confirm = () => dialogs.confirm;
global.alert = () => { };
global.prompt = () => dialogs.promptValue;
global.scrollTo = () => { };

global.Blob = function (parts) {
  this.parts = parts;
  this.size = String(parts.join("")).length;
};

global.URL = {
  createObjectURL: () => "blob:shim",
  revokeObjectURL: () => { }
};

global.FileReader = function () {
  this.readAsText = (file) => {
    this.result = file.text;
    if (this.onload) this.onload();
  };
};

global.btoa = (str) => Buffer.from(str, "binary").toString("base64");
global.atob = (str) => Buffer.from(str, "base64").toString("binary");

// ── Module Exports ────────────────────────────────────────────────────────────

module.exports = { document, localStorage, dialogs, registry, body, makeNode, findAll };
