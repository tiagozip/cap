(() => {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const WASM_VERSION = "0.0.8";
  const WIDGET_VERSION = "%%widgetVersion%%";
  const _browserHasHaptics =
    "vibrate" in navigator &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const _ctp = ["#f5c2e7","#cba6f7","#f38ba8","#fab387","#f9e2af","#a6e3a1","#94e2d5","#89dceb","#b4befe"];
  const _bg = (s) => {
    if (s === "cap") return "#89b4fa";
    let h = 0;
    for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
    return _ctp[Math.abs(h) % _ctp.length];
  };
  const _style = (t, i, n) => {
    const l = i === 0 ? "9999px" : "0";
    const r = i === n - 1 ? "9999px" : "0";
    return `color:#1e1e2e;background:${_bg(t)};margin-left:${i ? "-6px" : 0};padding:0 6px;border-radius:${l} ${r} ${r} ${l};font-weight:600`;
  };
  const log = {};
  for (const lvl of ["debug", "info", "warn", "error"]) {
    log[lvl] = (tags, ...args) => {
      if (window.CAP_SILENT || (lvl === "debug" && !window.CAP_DEBUG)) return;
      const fmt = tags.map((t) => `%c${t}`).join(" ");
      const styles = tags.map((t, i) => _style(t, i, tags.length));
      console[lvl === "debug" ? "log" : lvl](fmt, ...styles, ...args);
    };
  }
  const T = (sub) => (sub ? ["cap", sub] : ["cap"]);
  const since = (t) => `${Math.round(performance.now() - t)}ms`;
  const _err = (code, message) => Object.assign(new Error(message), { code });

  const pageString = (name) =>
    typeof window[name] === "string" ? window[name] : "";
  const customFetch = () =>
    typeof window.CAP_CUSTOM_FETCH === "function"
      ? window.CAP_CUSTOM_FETCH
      : null;

  const capFetch = (u, conf = {}) => {
    if (customFetch()) {
      return customFetch()(u, conf);
    }

    return fetch(u, conf);
  };

  const raceAbort = (promise, signal) => {
    if (!signal) return promise;
    promise.catch(() => {});
    if (signal.aborted) return Promise.reject(_err("aborted", "aborted"));
    return Promise.race([
      promise,
      new Promise((_, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(_err("aborted", "aborted")),
          { once: true },
        ),
      ),
    ]);
  };

  const readClaims = (token) => {
    try {
      return JSON.parse(
        atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
    } catch {
      return null;
    }
  };

  const I18N_KEYS = "%%i18nKeys%%".split(",");
  const I18N_ROWS = %%i18nData%%;

  function _resolveI18nMap(forced) {
    const prefs = forced
      ? [forced]
      : navigator.languages || [navigator.language || ""];
    for (let pref of prefs) {
      if (!pref) continue;
      pref = pref.toLowerCase();
      if (pref === "en" || pref.startsWith("en-")) return null;
      const code = I18N_ROWS[pref]
        ? pref
        : I18N_ROWS[pref.split("-")[0]]
          ? pref.split("-")[0]
          : null;
      if (!code) return null;
      const parts = I18N_ROWS[code].split("/");
      const map = {};
      I18N_KEYS.forEach((k, i) => {
        map[k] = parts[i];
      });
      map.lang = code;
      return map;
    }
    return null;
  }

  function prng(seed, length) {
    function fnv1a(str) {
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash +=
          (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
      }
      return hash >>> 0;
    }

    let state = fnv1a(seed);
    let result = "";

    function next() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state >>> 0;
    }

    while (result.length < length) {
      const rnd = next();
      result += rnd.toString(16).padStart(8, "0");
    }

    return result.substring(0, length);
  }

  const expandChallenge = ({ challenge, token }) =>
    Array.isArray(challenge)
      ? challenge
      : Array.from({ length: Math.min(challenge.c >>> 0, 10_000) }, (_, i) => [
          prng(`${token}${i + 1}`, challenge.s),
          prng(`${token}${i + 1}d`, challenge.d),
        ]);

  let _pakoPromise = null;
  async function _decompress(format, bytes, trailerless) {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();
    writer
      .write(bytes)
      .then(() => writer.close())
      .catch(() => {});
    const chunks = [];
    let len = 0;
    while (true) {
      let step;
      try {
        step = await reader.read();
      } catch (e) {
        if (trailerless && len) break;
        throw e;
      }
      if (step.done) break;
      chunks.push(step.value);
      len += step.value.length;
    }
    const out = new Uint8Array(len);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  }

  async function _inflateRaw(compressed) {
    if (typeof DecompressionStream !== "undefined") {
      try {
        return await _decompress("deflate-raw", compressed, false);
      } catch {}
      try {
        const wrapped = new Uint8Array(compressed.length + 2);
        wrapped[0] = 0x78;
        wrapped[1] = 0x01;
        wrapped.set(compressed, 2);
        return await _decompress("deflate", wrapped, true);
      } catch {}
    } else if (!_pakoPromise) {
      _pakoPromise = new Promise((resolve, reject) => {
        const url =
          pageString("CAP_PAKO_URL") ||
          "https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako_inflate.min.js";
        log.debug(T("instr"), "DecompressionStream unavailable, loading pako from", url);
        const script = document.createElement("script");
        script.src = url;
        const pakoNonce = pageString("CAP_SCRIPT_NONCE") || pageString("CAP_CSS_NONCE");
        if (pakoNonce) script.setAttribute("nonce", pakoNonce);
        script.onload = () => {
          if (window.pako?.inflateRaw) resolve(window.pako);
          else reject(new Error("pako loaded but inflateRaw is missing"));
        };
        script.onerror = () => {
          _pakoPromise = null;
          reject(new Error(`failed to load pako fallback from ${url}`));
        };
        document.head.appendChild(script);
      });
    }
    if (!_pakoPromise) throw new Error("instrumentation could not be inflated");
    const pako = await _pakoPromise;
    return pako.inflateRaw(compressed);
  }

  const INSTR_ERRORS = [
    "csp_blocked",
    "natives_tampered",
    "env_failed",
    "script_failed",
  ];
  const CSP_DOCS = "https://trycap.dev/guide/widget.html#content-security-policy";

  function startInstrumentation(instrBytes, host) {
    let finished = false;
    let ready = false;
    let wantFinal = false;
    let nonce = null;
    let timer = null;
    let iframe = null;
    let settle;
    let markReady;
    const out = new Promise((resolve) => {
      settle = resolve;
    });
    const session = {
      observing: false,
      result: null,
      ready: new Promise((resolve) => {
        markReady = resolve;
      }),
    };
    const send = () =>
      iframe?.contentWindow?.postMessage({ type: "cap:finalize", nonce }, "*");
    const finish = (value) => {
      if (finished) return;
      finished = true;
      session.result = value;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe?.remove();
      markReady();
      settle(value);
    };
    const onMessage = (ev) => {
      if (!iframe?.contentWindow || ev.source !== iframe.contentWindow) return;
      const d = ev.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "cap:ready") {
        ready = true;
        nonce = d.nonce;
        session.observing = d.observe === true;
        markReady();
        if (wantFinal) send();
      } else if (d.type === "cap:instr") {
        if (d.early === true) return;
        finish(
          d.blocked
            ? { __blocked: true, blockReason: d.blockReason || "automated_browser" }
            : d.result || { __timeout: true },
        );
      } else if (d.type === "cap:error") {
        finish({
          __error: INSTR_ERRORS.includes(d.reason) ? d.reason : "script_failed",
        });
      }
    };
    session.finalize = () => {
      if (!finished) {
        wantFinal = true;
        timer ??= setTimeout(() => finish({ __timeout: true }), 20000);
        if (ready) send();
      }
      return out;
    };
    session.stop = () => finish({ __timeout: true });
    window.addEventListener("message", onMessage);

    (async () => {
      const bin = atob(instrBytes);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const scriptText = new TextDecoder().decode(await _inflateRaw(bytes));
      if (finished) return;
      const isolated = window.CAP_ISOLATE === true;
      iframe = document.createElement("iframe");
      iframe.setAttribute(
        "sandbox",
        isolated ? "allow-scripts" : "allow-scripts allow-same-origin",
      );
      iframe.setAttribute("aria-hidden", "true");
      iframe.setAttribute("tabindex", "-1");
      iframe.style.cssText =
        "position:absolute;width:1px;height:1px;top:-9999px;left:-9999px;border:none;opacity:0;pointer-events:none;";
      const scriptNonce = pageString("CAP_SCRIPT_NONCE") || pageString("CAP_CSS_NONCE");
      const nonceAttr = scriptNonce
        ? ` nonce="${String(scriptNonce).replace(/"/g, "&quot;")}"`
        : "";
      iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body><script${nonceAttr}>${scriptText}\n</scr${"ipt"}></body></html>`;
      iframe.addEventListener("load", () => {
        if (isolated) {
          setTimeout(() => {
            if (!ready && !finished) finish({ __error: "csp_blocked" });
          }, 1000);
          return;
        }
        let ran = true;
        try {
          const doc = iframe.contentDocument;
          ran = !doc?.querySelector("script") || iframe.contentWindow.onload !== null;
        } catch {}
        if (ran) return;
        setTimeout(() => {
          if (!ready && !finished) finish({ __error: "csp_blocked" });
        }, 250);
      });
      (host.host?.getClientRects().length === 0
        ? document.documentElement
        : host
      ).appendChild(iframe);
    })().catch(() => finish({ __timeout: true }));

    return session;
  }

  const wasmCompiles = (() => {
    try {
      return (
        new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])) instanceof
        WebAssembly.Module
      );
    } catch {
      return false;
    }
  })();

  const wasmModules = {};

  const loadWasm = (name, file, override) => {
    if (wasmModules[file]) return wasmModules[file];

    const wasmUrl =
      pageString(override) ||
      `https://cdn.jsdelivr.net/npm/@cap.js/wasm@${WASM_VERSION}/browser/${file}`;

    const t0 = performance.now();
    log.debug(T("wasm"), "fetching", wasmUrl);
    wasmModules[file] = fetch(wasmUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch ${name}wasm: ${r.status}`);
        return r.arrayBuffer();
      })
      .then((buf) => WebAssembly.compile(buf))
      .then((mod) => {
        log.debug(T("wasm"), `${name}ready in ${since(t0)}`);
        return mod;
      })
      .catch((e) => {
        wasmModules[file] = null;
        log.warn(T("wasm"), `${name}load failed (${since(t0)}):`, e.message || e);
        throw e;
      });

    return wasmModules[file];
  };

  const getWasmModule = () =>
    loadWasm("", "cap_wasm_bg.wasm", "CAP_CUSTOM_WASM_URL");
  const getHashwxModule = () =>
    loadWasm("hashwx ", "hashwx.wasm", "CAP_CUSTOM_HASHWX_URL");

  const MAX_HASHWX_DIFFICULTY = 1_000_000_000;
  const MAX_HASHWX_NONCES_PER_HASH = 1_048_576;

  const canCompileWasm =
    typeof WebAssembly === "object" &&
    typeof WebAssembly.compile === "function";
  let prefetched = false;

  const preloadSolver = (resp) => {
    if (!canCompileWasm) return;
    const v2 = resp.format === 2 && Array.isArray(resp.challenges);
    const uses = (protocol) =>
      v2 && resp.challenges.some((ch) => ch?.protocol === protocol);
    if (uses("hashwx")) getHashwxModule().catch(() => {});
    if (!v2 || uses("sha256-pow")) getWasmModule().catch(() => {});
  };

  const prefersReducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const SPECULATIVE_DELAY_MS = 2500;
  const SPECULATIVE_WORKERS = 1;
  const SPECULATIVE_YIELD_MS = 120;
  const MAX_IDLE_REFRESHES = 6;
  const EXPIRY_CHECK_MS = 30_000;

  let _sharedWorkerUrl = null;

  function _getSharedWorkerUrl() {
    if (_sharedWorkerUrl) return _sharedWorkerUrl;

    _sharedWorkerUrl = URL.createObjectURL(
      new Blob([%%workerScript%%], { type: "application/javascript" }),
    );
    return _sharedWorkerUrl;
  }

  const WORKER_STOP_GRACE_MS = 250;

  class WorkerPool {
    constructor() {
      this._workers = [];
      this._idle = [];
      this._queue = [];
      this._wasmModule = null;
      this._spawnFailures = 0;
    }

    setWasm(wasmModule) {
      this._wasmModule = wasmModule;
    }

    _spawn() {
      const url = _getSharedWorkerUrl();
      const w = new Worker(url);
      this._workers.push(w);
      this._idle.push(w);
      return w;
    }

    _replaceWorker(deadWorker) {
      const idx = this._workers.indexOf(deadWorker);
      if (idx !== -1) this._workers.splice(idx, 1);
      const idleIdx = this._idle.indexOf(deadWorker);
      if (idleIdx !== -1) this._idle.splice(idleIdx, 1);

      try {
        deadWorker.terminate();
      } catch {}

      this._spawnFailures++;
      log.warn(T("pool"), `worker died, replacing (attempt ${this._spawnFailures}/3)`);
      if (this._spawnFailures > 3) {
        log.error(T("pool"), "worker spawn failed repeatedly, giving up");
        return null;
      }

      return this._spawn();
    }

    _ensureSize(n) {
      while (this._workers.length < n) this._spawn();
    }

    run(salt, target) {
      return new Promise((resolve, reject) => {
        this._queue.push({ salt, target, resolve, reject });
        this._dispatch();
      });
    }

    runMsg(msg, onProgress) {
      return new Promise((resolve, reject) => {
        this._queue.push({ msg, onProgress, resolve, reject });
        this._dispatch();
      });
    }

    _dispatch() {
      while (this._idle.length > 0 && this._queue.length > 0) {
        const worker = this._idle.shift();
        const task = this._queue.shift();
        const { resolve, reject } = task;
        const isMsg = task.msg !== undefined;

        let settled = false;

        const onMessage = ({ data }) => {
          if (settled) return;

          if (data && typeof data.progress === "number" && !data.found) {
            if (task.onProgress) {
              try { task.onProgress(data.progress, data); } catch {}
            }
            return;
          }
          settled = true;
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          this._spawnFailures = 0;
          this._idle.push(worker);
          if (!data.found) {
            reject(new Error(data.error || "worker failed"));
          } else {
            resolve(isMsg ? data : data.nonce);
          }
          this._dispatch();
        };

        const onError = (err) => {
          if (settled) return;
          settled = true;
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          const replacement = this._replaceWorker(worker);
          reject(err);
          if (replacement) {
            this._dispatch();
          }
        };

        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);

        if (isMsg) {
          worker.postMessage(task.msg);
        } else if (this._wasmModule) {
          worker.postMessage(
            { salt: task.salt, target: task.target, wasmModule: this._wasmModule },
            [],
          );
        } else {
          worker.postMessage({ salt: task.salt, target: task.target });
        }
      }
    }

    broadcast(msg) {
      for (const w of this._workers) {
        try {
          w.postMessage(msg);
        } catch {}
      }
    }

    terminate() {
      const workers = this._workers;
      this._workers = [];
      this._idle = [];
      this._queue = [];
      for (const w of workers) {
        try {
          w.postMessage({ kind: "stop" });
        } catch {}
      }
      setTimeout(() => {
        for (const w of workers) {
          try {
            w.terminate();
          } catch {}
        }
      }, WORKER_STOP_GRACE_MS);
    }
  }

  const HASHWX_EARLY_REST_MS = 4;
  const HASHWX_STALL_MS = 60_000;

  const startHashwx = (hashwxModule, parts, width) => {
    const pool = new WorkerPool();
    const nonces = new Array(parts.length).fill(null);
    const tried = new Array(parts.length).fill(0);
    const stallMs = Math.max(
      HASHWX_STALL_MS,
      Math.max(...parts.map(({ d }) => d)) / 40,
    );
    let left = parts.length;
    let failed = 0;
    let started = 0;
    let timer = null;
    let settle;
    const done = new Promise((resolve, reject) => {
      settle = { resolve, reject };
    });
    done.catch(() => {});

    const run = {
      done,
      nonces,
      broken: false,
      onProgress: null,
      share: (i) =>
        nonces[i] === null ? Math.min(0.99, tried[i] / parts[i].d) : 1,
      watch() {
        clearTimeout(timer);
        if (left === 0 || run.broken) return;
        timer = setTimeout(
          () => run.fail(new Error(`[cap] hashwx timed out after ${stallMs}ms`)),
          stallMs,
        );
      },
      fail(err) {
        run.broken = true;
        run.stop();
        settle.reject(_err("solve_failed", err?.message || "every hashwx worker failed"));
      },
      stop() {
        clearTimeout(timer);
        pool.terminate();
      },
      start(restMs, count = width) {
        if (left === 0) return;
        pool.broadcast({ kind: "pace", restMs });
        pool._ensureSize(count);
        for (; started < count; started++) {
          pool
            .runMsg(
              {
                kind: "hashwx",
                hashwxModule,
                parts,
                restMs,
                workerIndex: started,
                workerCount: width,
                solved: nonces.flatMap((nonce, i) => (nonce === null ? [] : i)),
              },
              (hashes, { part, nonce }) => {
                tried[part] += hashes;
                if (nonce !== undefined && nonces[part] === null) {
                  nonces[part] = nonce;
                  left--;
                  pool.broadcast({ kind: "solved", part });
                  if (timer) run.watch();
                }
                if (left === 0) {
                  run.stop();
                  settle.resolve();
                }
                run.onProgress?.();
              },
            )
            .catch((err) => {
              failed++;
              if (failed === started && left > 0) run.fail(err);
            });
        }
      },
    };
    return run;
  };

  const attachRoot = Element.prototype.attachShadow;
  const closedRoot = (el) => {
    let attach = attachRoot;
    if (!Function.prototype.toString.call(attach).includes("[native code]")) {
      const frame = document.createElement("iframe");
      frame.style.display = "none";
      document.documentElement.append(frame);
      attach = frame.contentWindow?.Element.prototype.attachShadow ?? attach;
      frame.remove();
    }
    return attach.call(el, { mode: "closed" });
  };
  const LABEL_SPOTS = [
    ["auto", "6px", "3.5px", "auto"],
    ["3.5px", "6px", "auto", "auto"],
    ["auto", "auto", "3.5px", "38%"],
    ["3.5px", "auto", "auto", "38%"],
  ];
  const LABEL_LOCK = [
    ["all", "initial"],
    ["position", "absolute"],
    ["display", "block"],
    ["z-index", "2147483647"],
    ["cursor", "pointer"],
    ...[
      "--cap-color",
      "--cap-focus-ring",
      "--cap-font",
      "--_t-text",
      "--_t-focus",
    ].map((name) => [name, "inherit"]),
  ];
  const LABEL_CSS = `slot{display:contents}a{display:inline-flex;align-items:center;box-sizing:border-box;min-height:24px;padding:3px 4px;border-radius:4px;font:12px/1 var(--cap-font,system-ui,-apple-system,"BlinkMacSystemFont","Segoe UI","Roboto","Helvetica Neue",arial,sans-serif);color:var(--cap-color,var(--_t-text));opacity:.8;text-decoration:underline;text-underline-offset:.18em;text-decoration-thickness:.08em}a:focus-visible{outline:2px solid var(--cap-focus-ring,var(--_t-focus));opacity:1}@media (forced-colors:active){a{opacity:1}a:focus-visible{outline-color:Highlight}}`;

  const lock = (el, rules) => {
    for (const [name, value] of rules)
      el.style.setProperty(name, value, "important");
  };

  const colorParts = (color) => {
    const n = color.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
    const alpha = color === "transparent" ? 0 : n[3] ?? 1;
    if (!color.startsWith("rgb")) return { alpha, light: null };
    const [r, g, b] = n.map((v) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    return { alpha, light: 0.2126 * r + 0.7152 * g + 0.0722 * b };
  };

  class CapWidget extends HTMLElement {
    static formAssociated = true;
    #resetTimer = null;
    #tokenExpires = 0;
    #workersCount = navigator.hardwareConcurrency || 8;
    token = null;
    #shadow;
    #div;
    #trigger;
    #credits;
    #creditsRoot;
    #creditsLink;
    #creditsWatch = null;
    #creditsEyes = null;
    #creditsTimer = null;
    #creditsSoon = null;
    #creditsSeen = new Map();
    #creditsMisses = 0;
    #creditsSpot = 0;
    #creditsGhost = false;
    #mendedAt = 0;
    #style;
    #troubleshootLink;
    #lastServerFailure = null;
    #solveStartedAt = 0;
    #host;
    #field;
    #solving = false;
    #inflight = null;
    #solveAction = null;
    #eventHandlers = new Map();
    #internals;

    #speculative = null;
    #speculativeTimer = null;
    #speculativePool = null;
    #interactionHandler = null;
    #i18n = null;
    #abort = null;
    #idleRefreshes = 0;
    #refreshOnVisible = false;
    #shownState = "";
    #flowAnim = null;
    #slowTimer = null;
    #invalidTimer = null;
    #schemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
    #handleScheme = () => {
      if (!this.#div) return;
      this.#div.classList.add("theme-switch");
      this.#div.offsetWidth;
      requestAnimationFrame(() => this.#div.classList.remove("theme-switch"));
    };
    #verifyingAt = 0;
    #slow = false;
    #tip = null;
    #tipTimer = null;
    #status = null;
    #statusTimer = null;
    #resizes = null;
    #pressedAt = Number.NEGATIVE_INFINITY;
    #pressWatch = null;
    #challengeStatus = 0;

    get #hasHaptics() {
      return (
        _browserHasHaptics &&
        !window.CAP_DISABLE_HAPTICS &&
        !this.hasAttribute("data-cap-disable-haptics")
      );
    }

    #makeSpeculativeState() {
      return {
        state: "idle",
        challengeResp: null,
        challenges: null,
        results: [],
        completedCount: 0,
        solvePromise: null,
        promoteFn: null,
        _listeners: [],
        pendingPromotion: null,
        token: null,
        tokenExpires: null,
        fetchP: null,
        refreshTimer: null,
        redeemError: null,
        failure: null,
        expired: false,

        notify() {
          for (const fn of this._listeners) fn();
          this._listeners = [];
        },

        onSettled(fn) {
          if (this.state === "done" || this.state === "error") {
            fn();
          } else {
            this._listeners.push(fn);
          }
        },
      };
    }

    #resetSpeculativeState() {
      this.#retireSpeculativeState();
      this.#attachInteractionListeners();
    }

    #retireSpeculativeState() {
      this.#detachInteractionListeners();
      const retired = this.#speculative;
      this.#dropChallenge(retired);
      this.#speculative = this.#makeSpeculativeState();
      if (
        !this.isConnected ||
        !retired ||
        retired.state === "done" ||
        retired.state === "error"
      )
        return;
      retired.state = "error";
      retired.notify();
    }

    #dropChallenge(spec) {
      if (!spec) return;
      clearTimeout(spec.refreshTimer);
      spec.challengeResp?._instr?.stop();
      spec.challengeResp?._hashwx?.stop();
    }

    #endpoint() {
      let apiEndpoint = this.getAttribute("data-cap-api-endpoint");
      if (!apiEndpoint && customFetch()) apiEndpoint = "/";
      if (!apiEndpoint) return null;
      return apiEndpoint.endsWith("/") ? apiEndpoint : `${apiEndpoint}/`;
    }

    #instrBlob(resp) {
      if (resp?.format === 2 && Array.isArray(resp.challenges)) {
        return (
          resp.challenges.find((ch) => ch?.protocol === "instrumentation")
            ?.payload?.blob ?? null
        );
      }
      return resp?.instrumentation ?? null;
    }

    #startInstr(resp) {
      const blob = this.#instrBlob(resp);
      if (!blob || !this.#shadow) return null;
      if (!resp._instr || resp._instr.result?.__timeout) {
        resp._instr = startInstrumentation(blob, this.#shadow);
      }
      return resp._instr;
    }

    #finalizeInstr(resp) {
      const session = this.#startInstr(resp);
      return session ? session.finalize() : Promise.resolve(null);
    }

    #fetchChallenge(signal, action = this.getAttribute("data-cap-action")) {
      const spec = this.#speculative;
      if (!spec) return Promise.reject(_err("aborted", "aborted"));
      if (spec.fetchP) return spec.fetchP;
      spec.action = action || null;
      const apiEndpoint = this.#endpoint();
      if (!apiEndpoint) {
        return Promise.reject(
          _err(
            "missing_endpoint",
            "Missing API endpoint. Either custom fetch or an API endpoint must be provided.",
          ),
        );
      }
      const pending = (async () => {
        this.#challengeStatus = 0;
        const query = new URLSearchParams();
        if (!wasmCompiles) query.set("wasm", "0");
        if (action) query.set("action", action);
        const qs = query.toString();
        const raw = await capFetch(`${apiEndpoint}challenge${qs ? `?${qs}` : ""}`, {
          method: "POST",
          signal: signal ?? this.#abort?.signal,
        });
        let resp;
        try {
          resp = await raw.json();
        } catch {
          throw _err("challenge_parse_error", "Failed to parse challenge response from server");
        }
        this.#challengeStatus = raw.status ?? 0;
        if (resp.error) {
          this.#lastServerFailure = {
            status: raw.status ?? null,
            error: resp.error,
            reference: resp.reference ?? null,
          };
          throw _err("network_error", resp.error);
        }
        resp._apiEndpoint = apiEndpoint;
        const issuedAt = readClaims(resp.token)?.iat;
        resp._skew = issuedAt > 1e12 ? issuedAt - Date.now() : 0;
        if (this.#speculative !== spec) return resp;
        spec.challengeResp = resp;
        preloadSolver(resp);
        if (resp.format !== 2) this.#warmPool();
        this.#startInstr(resp);
        this.#scheduleRefresh(spec, resp);
        return resp;
      })();
      spec.fetchP = pending;
      pending.catch(() => {
        if (spec.fetchP === pending) spec.fetchP = null;
      });
      return pending;
    }

    #scheduleRefresh(spec, resp) {
      clearTimeout(spec.refreshTimer);
      let ttl = Number.NaN;
      const claims = readClaims(resp.token);
      if (claims)
        ttl = Math.min(claims.exp, Number(resp.expires) || claims.exp) - claims.iat;
      if (!(ttl > 0)) ttl = Number(resp.expires) - Date.now();
      if (!(ttl > 60_000 && ttl < 86_400_000)) ttl = 300_000;
      const hashwx =
        resp.format === 2 &&
        resp.challenges?.some?.((ch) => ch?.protocol === "hashwx");
      const margin = Math.min(
        ttl / 2,
        Math.max(hashwx ? 120_000 : 30_000, ttl * (hashwx ? 0.3 : 0.15)),
      );
      spec.refreshTimer = setTimeout(() => {
        if (this.#speculative !== spec || this.#solving || spec.token) return;
        if (spec.challengeResp !== resp) return;
        if (spec.state !== "idle" && spec.state !== "done") return;
        this.#resetSpeculativeState();
        if (this.#idleRefreshes >= MAX_IDLE_REFRESHES) return;
        if (document.hidden) {
          this.#refreshOnVisible = true;
          return;
        }
        this.#idleRefreshes++;
        this.#prefetch();
      }, ttl - margin);
    }

    #takeChallenge() {
      const spec = this.#speculative;
      const resp = spec.challengeResp;
      spec.challengeResp = null;
      spec.fetchP = null;
      clearTimeout(spec.refreshTimer);
      return resp;
    }

    #prefetch() {
      const spec = this.#speculative;
      if (!spec || spec.challengeResp || spec.fetchP) return;
      if (!this.#endpoint() || !this.#isVisible()) return;
      prefetched = true;
      this.#fetchChallenge().catch(() => {});
    }

    #detachInteractionListeners() {
      if (this.#interactionHandler) {
        window.removeEventListener("mousemove", this.#interactionHandler);
        window.removeEventListener("touchstart", this.#interactionHandler);
        window.removeEventListener("keydown", this.#interactionHandler);
        this.#interactionHandler = null;
      }
    }

    #attachInteractionListeners() {
      this.#detachInteractionListeners();
      let lastCheck = -Infinity;
      const handler = () => {
        const now = performance.now();
        if (now - lastCheck < 200) return;
        lastCheck = now;
        if (!this.#isVisible()) return;
        this.#detachInteractionListeners();
        this.#idleRefreshes = 0;
        this.#onFirstInteraction();
      };
      this.#interactionHandler = handler;
      window.addEventListener("mousemove", handler, { passive: true });
      window.addEventListener("touchstart", handler, { passive: true });
      window.addEventListener("keydown", handler, { passive: true });
    }

    #isVisible() {
      if (typeof this.checkVisibility === "function") {
        return this.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        });
      }
      return !!(this.offsetParent || this.getClientRects().length > 0);
    }

    #logInvisible() {
      if (!this.#isVisible()) log.info(T("challenges"), "solved invisible challenge");
    }

    #onFirstInteraction() {
      this.#prefetch();
      if (this.#speculative.state !== "idle") return;
      if (!this.#isVisible()) return;
      this.#speculative.state = "waiting";
      this.#speculativeTimer = setTimeout(() => {
        this.#beginSpeculativeSolve();
      }, SPECULATIVE_DELAY_MS);
    }

    async #beginSpeculativeSolve() {
      const spec = this.#speculative;
      if (spec?.state !== "waiting") return;
      spec.state = "fetching";
      spec._t0 = performance.now();

      if (!this.#endpoint()) {
        spec.state = "idle";
        return;
      }

      try {
        const resp = await this.#fetchChallenge();
        if (this.#speculative !== spec) return;

        if (resp.format === 2 && Array.isArray(resp.challenges)) {
          spec.state = "idle";
          spec.notify();
          await this.#startEarly(spec, resp);
          return;
        }

        const challenges = expandChallenge(resp);
        spec.challenges = challenges;
        spec.state = "solving";

        spec.solvePromise = this.#speculativeSolveAll(
          challenges,
          spec,
        ).catch((err) => {
          if (this.#speculative !== spec) return;
          spec.failure = err;
          spec.state = "error";
          spec.notify();
        });
      } catch (err) {
        if (this.#speculative !== spec) return;
        spec.failure = err;
        spec.state = "error";
        spec.notify();
      }
    }

    async #startEarly(spec, resp) {
      const parts = this.#hashwxParts(resp.challenges);
      if (!parts.length) return;
      const hashwxModule = await getHashwxModule().catch(() => null);
      if (!hashwxModule || this.#speculative !== spec || spec.challengeResp !== resp) return;
      resp._hashwx = startHashwx(hashwxModule, parts, this.#hashwxWidth());
      resp._hashwx.start(HASHWX_EARLY_REST_MS, 1);
    }

    #hashwxWidth() {
      return Math.max(1, this.#workersCount);
    }

    #hashwxParts(challenges) {
      return challenges.flatMap((ch) => {
        if (ch?.protocol !== "hashwx") return [];
        const { c, d, n } = ch.payload ?? {};
        if (
          typeof c !== "string" ||
          !/^[0-9a-f]{64}$/i.test(c) ||
          !Number.isInteger(d) ||
          d < 1 ||
          d > MAX_HASHWX_DIFFICULTY ||
          !Number.isInteger(n) ||
          n < 1 ||
          n > MAX_HASHWX_NONCES_PER_HASH
        ) {
          throw _err("challenge_unsupported", "malformed hashwx challenge payload");
        }
        return { c, d, n };
      });
    }

    #warmPool() {
      if (this.#speculativePool) return;
      this.#speculativePool = new WorkerPool();
      this.#speculativePool._spawn();
    }

    async #speculativeSolveAll(challenges, spec) {
      _getSharedWorkerUrl();

      let wasmModule = null;
      try {
        wasmModule = await getWasmModule();
      } catch {}

      if (this.#speculative !== spec) return [];
      this.#warmPool();
      this.#speculativePool.setWasm(wasmModule);

      const total = challenges.length;
      const results = new Array(total);

      let concurrency = SPECULATIVE_WORKERS;
      let promoted = false;

      spec.promoteFn = (fullCount) => {
        if (promoted || !this.#speculativePool) return;
        promoted = true;
        concurrency = fullCount;
        this.#speculativePool._ensureSize(fullCount);
      };

      if (spec.pendingPromotion !== null) {
        spec.promoteFn(spec.pendingPromotion);
        spec.pendingPromotion = null;
      }

      let nextIndex = 0;

      while (nextIndex < total) {
        if (this.#speculative !== spec || !this.#speculativePool) return results;
        const batchSize = concurrency;
        const batch = [];
        const batchIndices = [];

        for (let i = 0; i < batchSize && nextIndex < total; i++) {
          batchIndices.push(nextIndex);
          batch.push(challenges[nextIndex]);
          nextIndex++;
        }

        this.#speculativePool._ensureSize(Math.max(concurrency, batchSize));

        const batchResults = await Promise.all(
          batch.map((challenge) =>
            this.#speculativePool
              .run(challenge[0], challenge[1])
              .then((nonce) => {
                spec.completedCount++;
                return nonce;
              }),
          ),
        );

        for (let i = 0; i < batchIndices.length; i++) {
          results[batchIndices[i]] = batchResults[i];
        }

        if (!promoted && nextIndex < total) {
          await new Promise((resolve) =>
            setTimeout(resolve, SPECULATIVE_YIELD_MS),
          );
        }
      }

      if (this.#speculative !== spec) return results;
      spec.results = results;
      spec.state = "redeeming";
      this.#speculativeRedeem(results, spec);
      return results;
    }

    async #speculativeRedeem(solutions, spec) {
      let answered = false;
      try {
        if (this.#speculative !== spec) return;
        const challengeResp = spec.challengeResp;
        const apiEndpoint = challengeResp._apiEndpoint;
        if (!apiEndpoint)
          throw _err("missing_endpoint", "speculative redeem: missing apiEndpoint");

        const session = this.#startInstr(challengeResp);
        if (session) {
          await Promise.race([
            session.ready,
            new Promise((resolve) => setTimeout(resolve, 5000)),
          ]);
          if (this.#speculative !== spec) return;
        }
        if (session?.observing) {
          spec.state = "done";
          spec.notify();
          return;
        }

        let instrOut = null;
        if (session) {
          instrOut = await session.finalize();
          if (this.#speculative !== spec) return;
          if (instrOut?.__timeout || instrOut?.__blocked || instrOut?.__error) {
            spec.state = "done";
            spec.notify();
            return;
          }
        }

        const redeemRaw = await capFetch(`${apiEndpoint}redeem`, {
          method: "POST",
          body: JSON.stringify({
            token: challengeResp.token,
            solutions,
            ...(instrOut && { instr: instrOut }),
          }),
          headers: { "Content-Type": "application/json" },
          signal: this.#abort?.signal,
        });

        answered = true;
        let resp;
        try {
          resp = await redeemRaw.json();
        } catch {
          throw new Error("Failed to parse server response");
        }

        if (this.#speculative !== spec) return;
        if (!resp.success) {
          spec.expired = resp.reason === "expired";
          throw new Error(resp.error || "Invalid solution");
        }

        spec.token = resp.token;
        spec.tokenExpires =
          new Date(resp.expires).getTime() - challengeResp._skew;
        spec.state = "done";
        spec._invisibleElapsed = spec._t0 ? since(spec._t0) : "?";
        spec.notify();
      } catch (err) {
        if (this.#speculative !== spec) return;
        if (answered) spec.redeemError = err?.message || "Invalid solution";
        spec.state = "done";
        spec.notify();
      }
    }

    get #fieldName() {
      return this.getAttribute("data-cap-hidden-field-name") || "cap-token";
    }

    #setToken(value) {
      if (this.#field) this.#field.value = value;
    }

    getI18nText(key, defaultValue) {
      return (
        this.getAttribute(`data-cap-i18n-${key}`) ||
        this.#i18n?.[key] ||
        defaultValue
      );
    }

    #langOf(text) {
      for (const { name, value } of this.attributes) {
        if (name.startsWith("data-cap-i18n-") && value === text)
          return this.closest("[lang]")?.lang ?? "";
      }
      return this.#i18n?.lang ?? "en";
    }

    #write(element, text) {
      element.lang = this.#langOf(text);
      element.textContent = text;
    }

    #nameTrigger(key) {
      const custom = this.getAttribute(`data-cap-i18n-${key}`);
      if (custom) this.#trigger.setAttribute("aria-label", custom);
      else this.#trigger.removeAttribute("aria-label");
    }

    #announce(parts, delay = 0) {
      clearTimeout(this.#statusTimer);
      if (delay || !parts.length) this.#status.replaceChildren();
      this.#statusTimer = setTimeout(() => {
        this.#status.replaceChildren(
          ...parts.flatMap((part, i) => {
            const span = document.createElement("span");
            this.#write(span, part);
            return i ? [". ", span] : [span];
          }),
        );
      }, delay);
    }

    #announceError(...parts) {
      this.#nameTrigger("error-aria-label");
      const custom = this.getAttribute("data-cap-i18n-error-aria-label");
      this.#announce(custom ? [custom] : parts);
    }

    #watchExpiry() {
      clearTimeout(this.#resetTimer);
      const left = this.#tokenExpires - Date.now();
      if (left <= 0) return this.#expire();
      this.#resetTimer = setTimeout(
        () => this.#watchExpiry(),
        Math.min(left, EXPIRY_CHECK_MS),
      );
    }

    #accept(token, expires) {
      this.#retireSpeculativeState();
      this.#setToken(token);
      this.token = token;
      this.#tokenExpires = expires;
      const expiresIn = expires - Date.now();
      const valid = expiresIn > 0 && expiresIn < 24 * 60 * 60 * 1000;
      if (valid) this.#watchExpiry();

      this.#nameTrigger("verified-aria-label");
      this.#announce([
        this.getI18nText(
          "verified-aria-label",
          "We have verified you're a human, you may now continue",
        ),
      ]);
      if (this.#hasHaptics) navigator.vibrate([10, 50, 20, 30, 40]);
      this.#logInvisible();

      this.dispatchEvent("solve", { token });
      this.#speculativePool?.terminate();
      this.#speculativePool = null;
      if (!valid && this.token === token)
        this.error("Invalid expiration time", "invalid_expires");
      return { success: true, token };
    }

    #commitSpeculativeToken() {
      const { token, tokenExpires, _invisibleElapsed } = this.#speculative;
      log.debug(T("solve"), `served from speculative cache (saved ${_invisibleElapsed || "?"})`);
      this.dispatchEvent("progress", { progress: 100 });
      return this.#accept(token, tokenExpires);
    }

    #resolveI18n() {
      this.#i18n = _resolveI18nMap(
        window.CAP_LANG || this.getAttribute("data-cap-lang"),
      );
    }

    static get observedAttributes() {
      return [
        "onsolve",
        "onprogress",
        "onreset",
        "onerror",
        "data-cap-worker-count",
        "data-cap-i18n-initial-state",
        "required",
        "data-cap-theme",
      ];
    }

    constructor() {
      super();
      this.boundHandleProgress = this.handleProgress.bind(this);
      this.boundHandleSolve = this.handleSolve.bind(this);
      this.boundHandleError = this.handleError.bind(this);
      this.boundHandleReset = this.handleReset.bind(this);

      try {
        this.#internals = this.attachInternals();
      } catch {}
    }

    #watchPresses() {
      if (this.#pressWatch || !this.isConnected) return;
      this.#pressWatch = new AbortController();
      const options = { passive: true, capture: true, signal: this.#pressWatch.signal };
      window.addEventListener("click", (e) => {
        if (e.composedPath()[0]?.closest?.("button, input, [role=button]"))
          this.#pressedAt = performance.now();
      }, options);
      window.addEventListener("keydown", (e) => {
        if (e.key === "Enter") this.#pressedAt = performance.now();
      }, options);
      window.addEventListener("input", () => {
        this.#pressedAt = Number.NEGATIVE_INFINITY;
      }, options);
    }

    #updateValidity() {
      if (this.hasAttribute("required")) this.#watchPresses();
      if (!this.#internals?.setValidity) return;
      if (this.hasAttribute("required") && !this.token) {
        this.#internals.setValidity(
          { valueMissing: true },
          this.getI18nText("required-label", "Please verify you're human"),
          this.#div || this,
        );
      } else {
        this.#internals.setValidity({});
      }
    }

    initialize() {
      this.#abort = new AbortController();
      if (!this.#speculative) {
        this.#speculative = this.#makeSpeculativeState();
      }
    }

    #bindCallback(name) {
      const eventName = name.slice(2);
      const oldHandler = this.#eventHandlers.get(name);
      if (oldHandler) {
        this.removeEventListener(eventName, oldHandler);
        this.#eventHandlers.delete(name);
      }
      if (!this.getAttribute(name)) return;

      const handler = (event) => {
        const callback = this.getAttribute(name);
        if (typeof window[callback] === "function") {
          window[callback].call(this, event);
        }
      };
      this.#eventHandlers.set(name, handler);
      this.addEventListener(eventName, handler);
    }

    attributeChangedCallback(name, _, value) {
      if (name.startsWith("on")) this.#bindCallback(name);

      if (name === "data-cap-worker-count") {
        this.setWorkersCount(parseInt(value, 10));
      }

      if (
        name === "data-cap-i18n-initial-state" &&
        this.#div?.querySelector(".label.active")
      ) {
        this.animateLabel(
          this.getI18nText("initial-state", "Verify you're human"),
        );
      }

      if (name === "required") {
        this.#updateValidity();
      }

      if (name === "data-cap-theme") {
        this.#handleScheme();
      }
    }

    async connectedCallback() {
      this.#host = this;

      if (!this.shadowRoot) {
        this.#shadow = this.attachShadow({ mode: "open", delegatesFocus: true });
      } else {
        this.#shadow = this.shadowRoot;
      }

      this.#div = document.createElement("div");
      for (const name of ["onsolve", "onprogress", "onreset", "onerror"]) {
        if (!this.#eventHandlers.has(name)) this.#bindCallback(name);
      }
      this.#resolveI18n();
      this.createUI();
      this.addEventListeners();
      this.initialize();
      this.#trigger.removeAttribute("disabled");
      this.#trigger.removeAttribute("aria-disabled");

      const workers = this.getAttribute("data-cap-worker-count");
      const parsedWorkers = workers ? parseInt(workers, 10) : null;
      this.setWorkersCount(parsedWorkers || navigator.hardwareConcurrency || 8);
      this.#field = document.createElement("input");
      this.#field.type = "hidden";
      this.#field.name = this.#fieldName;
      this.#host.replaceChildren(this.#field);

      log.debug(T(), `widget ready (workers=${this.#workersCount}, haptics=${this.#hasHaptics})`);
      this.#attachInteractionListeners();
      this.#prefetch();
      this.#updateValidity();
      this.#fitLabel();
      this.#handleScheme();
      let width = this.#div.clientWidth;
      this.#resizes = new ResizeObserver(() => {
        if (this.#div.clientWidth === width) return;
        width = this.#div.clientWidth;
        this.#fitLabel();
      });
      this.#resizes.observe(this.#div);

      this.addEventListener("invalid", this.#handleInvalid);
      document.addEventListener("visibilitychange", this.#handleVisibility);
      this.#schemeQuery?.addEventListener("change", this.#handleScheme);
    }

    #handleVisibility = () => {
      if (document.hidden || !this.#refreshOnVisible) return;
      this.#refreshOnVisible = false;
      this.#prefetch();
    };

    #handleInvalid = (e) => {
      if (!this.#div) return;
      if (performance.now() - this.#pressedAt > 1000) return;
      this.#div.classList.remove("invalid");
      void this.#div.offsetWidth;
      this.#div.classList.add("invalid");
      clearTimeout(this.#invalidTimer);
      this.#invalidTimer = setTimeout(() => this.#div?.classList.remove("invalid"), 4000);
      const firstInvalid = [...(this.#internals?.form?.elements ?? [])].find(
        (field) => field.localName !== "fieldset" && field.matches(":invalid"),
      );
      if (firstInvalid && firstInvalid !== this) return;
      if (this.#tip?.showPopover && !this.#shownState) {
        e?.preventDefault();
        this.#showTip();
      }
      const r = this.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) {
        try {
          this.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
        } catch {
          this.scrollIntoView();
        }
      }
      this.#trigger?.focus({ preventScroll: true });
    };

    solve(options) {
      const action =
        typeof options?.action === "string"
          ? options.action
          : (this.getAttribute("data-cap-action") ?? "");
      if (this.#solveAction !== null && action !== this.#solveAction) {
        if (this.#inflight)
          return this.#inflight.catch(() => {}).then(() => this.solve(options));
        if (this.token) this.reset();
      }
      if (this.token && this.#tokenExpires - Date.now() > 5000)
        return Promise.resolve({ success: true, token: this.token });
      if (this.token) this.reset();
      if (this.#inflight) return this.#inflight;
      this.#solveAction = action;
      const pending = this.#solve(false)
        .then(
          (result) =>
            result ??
            Promise.reject(_err("solve_failed", "Cap couldn't get a token")),
        )
        .catch((e) => {
          if (this.#inflight === pending) this.#solveAction = null;
          throw e;
        })
        .finally(() => {
          if (this.#inflight === pending) this.#inflight = null;
        });
      this.#inflight = pending;
      return pending;
    }

    #cancelSolve() {
      if (!this.#inflight) return;
      this.#abort?.abort();
      this.#abort = new AbortController();
      this.#inflight = null;
      this.#solving = false;
    }

    async #solve(retried) {
      if (this.#solving) return;
      let retry = false;

      this.#enforceCredits();
      const _solveT0 = performance.now();
      this.#solveStartedAt = Date.now();
      this.#lastServerFailure = null;
      let usedResp = null;
      let reported = null;
      const signal = this.#abort?.signal;
      log.debug(T("solve"), "starting");

      try {
        this.#solving = true;
        this.updateUI(
          "verifying",
          this.getI18nText("verifying-label", "Verifying..."),
          true,
        );
        this.#nameTrigger("verifying-aria-label");
        this.#announce(
          [
            this.getI18nText(
              "verifying-aria-label",
              "Verifying you're a human, please wait",
            ),
          ],
          400,
        );
        this.dispatchEvent("progress", { progress: 0 });

        try {
          const apiEndpoint = this.#endpoint();
          if (!apiEndpoint) {
            throw _err(
              "missing_endpoint",
              "Missing API endpoint. Either custom fetch or an API endpoint must be provided.",
            );
          }

          let solutions;
          let challengeResp;

          const fallbackAction = this.getAttribute("data-cap-action") || null;
          const action = this.#solveAction || null;
          const specAction = this.#speculative.action;
          if ((specAction === undefined ? fallbackAction : specAction) !== action) {
            if (this.#speculativeTimer) {
              clearTimeout(this.#speculativeTimer);
              this.#speculativeTimer = null;
            }
            this.#resetSpeculativeState();
          }

          if (
            this.#speculative.state === "done" &&
            this.#speculative.token &&
            this.#speculative.tokenExpires &&
            Date.now() < this.#speculative.tokenExpires
          ) {
            return this.#commitSpeculativeToken();
          }

          if (this.#speculative.redeemError) {
            throw _err(
              this.#speculative.expired && !retried
                ? "expired"
                : "invalid_solution",
              this.#speculative.redeemError,
            );
          }

          if (this.#speculative.state === "done") {
            solutions = this.#speculative.results;
            challengeResp = this.#speculative.challengeResp;
            this.dispatchEvent("progress", { progress: 100 });
          } else if (
            this.#speculative.state === "solving" ||
            this.#speculative.state === "redeeming" ||
            this.#speculative.state === "fetching" ||
            this.#speculative.state === "waiting"
          ) {
            if (this.#speculative.state === "waiting") {
              if (this.#speculativeTimer) {
                clearTimeout(this.#speculativeTimer);
                this.#speculativeTimer = null;
              }
              this.#beginSpeculativeSolve();
            }

            this.#speculative.pendingPromotion = this.#workersCount;
            if (this.#speculative.promoteFn) {
              this.#speculative.promoteFn(this.#workersCount);
            }

            const progressInterval = setInterval(() => {
              if (signal?.aborted || !this.#speculative) {
                clearInterval(progressInterval);
                return;
              }
              const st = this.#speculative.state;
              if (st === "done" || st === "error") {
                clearInterval(progressInterval);
                return;
              }
              const total = this.#speculative.challenges
                ? this.#speculative.challenges.length
                : 1;
              const done = this.#speculative.completedCount;
              const visual =
                st === "redeeming"
                  ? 99
                  : st === "fetching" || st === "waiting"
                    ? 0
                    : Math.min(98, Math.round((done / total) * 100));
              this.dispatchEvent("progress", { progress: visual });
            }, 150);

            const awaited = this.#speculative;
            await new Promise((resolve) => awaited.onSettled(resolve));
            clearInterval(progressInterval);
            if (signal?.aborted || this.#speculative !== awaited) return;

            if (
              this.#speculative.state === "idle" &&
              this.#speculative.challengeResp?.format === 2 &&
              Array.isArray(this.#speculative.challengeResp.challenges)
            ) {
              challengeResp = this.#takeChallenge();
              usedResp = challengeResp;
              solutions = await this.solveChallengesV2(
                challengeResp.challenges,
                signal,
                challengeResp,
              );
            } else {
              if (this.#speculative.state !== "done") {
                throw this.#speculative.failure ?? _err("solve_failed", "Unable to solve challenge");
              }

            if (
              this.#speculative.token &&
              this.#speculative.tokenExpires &&
              Date.now() < this.#speculative.tokenExpires
            ) {
              return this.#commitSpeculativeToken();
            }

            if (this.#speculative.redeemError) {
              throw _err(
                this.#speculative.expired && !retried
                  ? "expired"
                  : "invalid_solution",
                this.#speculative.redeemError,
              );
            }

            solutions = this.#speculative.results;
            challengeResp = this.#speculative.challengeResp;
            this.dispatchEvent("progress", { progress: 100 });
            }
          } else {
            if (!this.#speculative.challengeResp) {
              await this.#fetchChallenge(signal, action);
            }
            if (signal?.aborted || !this.#speculative) return;
            challengeResp = this.#takeChallenge();
            if (!challengeResp) throw _err("network_error", "Failed to fetch challenge");
            usedResp = challengeResp;

            if (
              challengeResp.format === 2 &&
              Array.isArray(challengeResp.challenges)
            ) {
              solutions = await this.solveChallengesV2(
                challengeResp.challenges,
                signal,
                challengeResp,
              );
            } else {
              solutions = await this.solveChallenges(
                expandChallenge(challengeResp),
                signal,
              );
            }
          }

          usedResp = challengeResp;
          const v2 = challengeResp.format === 2;
          const instrOut = v2 ? null : await this.#finalizeInstr(challengeResp);
          if (signal?.aborted || !this.#speculative) return;

          const v2Fail = v2
            ? solutions?.find?.((x) => x?.error || x?.timeout || x?.blocked)
            : null;
          const instrFail = v2Fail
            ? {
                __error: v2Fail.error,
                __timeout: v2Fail.timeout,
                __blocked: v2Fail.blocked,
              }
            : instrOut?.__timeout || instrOut?.__blocked || instrOut?.__error
              ? instrOut
              : null;

          if (instrFail) {
            capFetch(`${apiEndpoint}redeem`, {
              method: "POST",
              body: JSON.stringify({
                token: challengeResp.token,
                solutions,
                ...(!v2 && instrFail.__error && { instr_error: instrFail.__error }),
                ...(!v2 && instrFail.__blocked && { instr_blocked: true }),
                ...(!v2 && instrFail.__timeout && { instr_timeout: true }),
              }),
              headers: { "Content-Type": "application/json" },
              signal,
            })
              .then((res) => res.json())
              .then(({ reference }) => {
                if (!reference || this.#lastServerFailure !== failure) return;
                failure.reference = reference;
                this.#troubleshootLink?.setAttribute("href", this.#troubleshootHref());
              })
              .catch(() => {});

            const csp = instrFail.__error === "csp_blocked";
            const timedOut = !instrFail.__error && !instrFail.__blocked;
            const failure = {
              instrFailure: {
                error: instrFail.__error ?? null,
                blocked: !!instrFail.__blocked,
                timeout: !!instrFail.__timeout,
                blockReason: instrFail.blockReason ?? null,
              },
            };
            this.#lastServerFailure = failure;
            if (timedOut) {
              this.#showRetry(
                "error",
                this.getI18nText("retry-label", "Retry"),
                this.getI18nText("timeout-label", "Took too long"),
              );
            } else {
              this.updateUIBlocked(
                csp
                  ? this.getI18nText("csp-error-label", "Blocked by this website")
                  : instrFail.__blocked
                    ? this.getI18nText("blocked-label", "Couldn't verify this browser")
                    : this.getI18nText("instr-error-label", "Couldn't start verification"),
                true,
              );
            }
            this.#resetSpeculativeState();
            const instrCode = instrFail.__error
              ? `instr_${instrFail.__error}`
              : instrFail.__blocked
                ? "instr_blocked"
                : "instr_timeout";
            const instrMsg = csp
              ? "The page's Content-Security-Policy blocked Cap's instrumentation frame"
              : instrFail.__error
                ? `Instrumentation failed (${instrFail.__error})`
                : instrFail.__blocked
                  ? `Instrumentation blocked (${instrFail.blockReason || "automated_browser"})`
                  : "Instrumentation timed out";
            this.removeEventListener("error", this.boundHandleError);
            const errEvent = new CustomEvent("error", {
              bubbles: true,
              composed: true,
              detail: { isCap: true, code: instrCode, message: instrMsg },
            });
            super.dispatchEvent(errEvent);
            this.addEventListener("error", this.boundHandleError);
            this.executeAttributeCode("onerror", errEvent);
            log.error(
              T("instr"),
              csp
                ? `[${instrCode}] ${instrMsg}. Set window.CAP_SCRIPT_NONCE to the nonce in your script-src before the widget loads, see ${CSP_DOCS}`
                : `[${instrCode}] ${instrMsg}`,
            );
            reported = _err(instrCode, instrMsg);
            throw reported;
          }

          const { token } = challengeResp;

          const redeemResponse = await capFetch(`${apiEndpoint}redeem`, {
            method: "POST",
            body: JSON.stringify({
              token,
              solutions,
              ...(instrOut && { instr: instrOut }),
            }),
            headers: { "Content-Type": "application/json" },
            signal,
          });

          let resp;
          try {
            resp = await redeemResponse.json();
          } catch {
            throw _err("redeem_failed", "Failed to parse server response");
          }

          if (signal?.aborted || !this.#speculative) return;

          this.dispatchEvent("progress", { progress: 100 });
          if (!resp.success) {
            this.#lastServerFailure = {
              status: redeemResponse.status,
              reason: resp.reason ?? null,
              error: resp.error ?? null,
              instrError: resp.instr_error === true,
              blockedBy: resp.blockedBy ?? resp.flags ?? null,
              reference: resp.reference ?? null,
            };
            throw _err(
              resp.reason === "expired" && !retried
                ? "expired"
                : "invalid_solution",
              resp.error || "Invalid solution",
            );
          }

          log.debug(T("solve"), `verified in ${since(_solveT0)}`);
          return this.#accept(
            resp.token,
            new Date(resp.expires).getTime() - challengeResp._skew,
          );
        } catch (err) {
          if (err === reported) throw err;
          if (signal?.aborted || !this.#speculative) return;
          if (err?.code !== "expired") {
            this.#resetSpeculativeState();
            this.error(err.message, err.code || "solve_failed");
            throw err;
          }
          log.debug(T("solve"), "challenge expired, solving a fresh one");
          this.#retireSpeculativeState();
          retry = true;
        }
      } finally {
        usedResp?._instr?.stop();
        if (this.#abort?.signal === signal) this.#solving = false;
      }
      if (retry) return this.#solve(true);
    }

    async solveChallengesV2(challenges, signal, resp) {
      const owner = resp ?? { format: 2, challenges };
      const total = challenges.length;
      let completed = 0;

      const solutions = new Array(challenges.length);
      for (let i = 0; i < challenges.length; i++) {
        const ch = challenges[i];
        if (
          !ch ||
          typeof ch !== "object" ||
          !(
            ch.protocol === "sha256-pow" ||
            ch.protocol === "rsw" ||
            ch.protocol === "hashwx" ||
            ch.protocol === "instrumentation"
          )
        ) {
          throw _err("challenge_unsupported", `unsupported format-2 protocol '${ch?.protocol}'`);
        }
      }

      const needsCapWasm = challenges.some((ch) => ch.protocol === "sha256-pow");
      const hashwxParts = this.#hashwxParts(challenges);
      const hashwxAt = challenges.flatMap((ch, i) => (ch.protocol === "hashwx" ? i : []));

      const wasmSupported =
        typeof WebAssembly === "object" &&
        typeof WebAssembly.instantiate === "function";

      let wasmModule = null;
      if (wasmSupported && needsCapWasm) {
        try { wasmModule = await getWasmModule(); }
        catch (e) { log.warn(T("wasm"), "unavailable, falling back to JS solver:", e.message || e); }
      }

      let hashwx = owner._hashwx;
      if (hashwxParts.length && (!hashwx || hashwx.broken)) {
        if (!wasmSupported) {
          throw _err("challenge_unsupported", "hashwx requires WebAssembly");
        }
        hashwx = startHashwx(await getHashwxModule(), hashwxParts, this.#hashwxWidth());
      }

      const poolTasks = challenges.filter(
        (ch) => ch.protocol === "sha256-pow" || ch.protocol === "rsw",
      ).length;
      const poolSize = Math.min(this.#workersCount, poolTasks);
      const pool = new WorkerPool();
      pool.setWasm(wasmModule);
      pool._ensureSize(poolSize);

      let closed = false;

      const TASK_TIMEOUT_MS = 60_000;
      const withTimeout = (promise, label, ms = TASK_TIMEOUT_MS) => {
        let timer;
        return Promise.race([
          promise,
          new Promise((_, rej) => {
            timer = setTimeout(
              () => rej(new Error(`[cap] ${label} timed out after ${ms}ms`)),
              ms,
            );
          }),
        ]).finally(() => clearTimeout(timer));
      };

      const inFlight = new Array(challenges.length).fill(0);
      const emit = () => {
        if (closed) return;
        let sum = inFlight.reduce((a, b) => a + b, 0) + completed;
        for (let i = 0; i < hashwxAt.length; i++) sum += hashwx.share(i);
        const visual = Math.min(99, Math.round((sum / total) * 100));
        this.dispatchEvent("progress", { progress: visual });
      };

      if (hashwx) {
        hashwx.onProgress = emit;
        hashwx.start(0);
        hashwx.watch();
        emit();
      }

      try {
        await raceAbort(Promise.all([
          hashwx?.done.then(() => {
            hashwxAt.forEach((idx, i) => {
              solutions[idx] = { nonce: hashwx.nonces[i] };
            });
          }),
          ...challenges.map((ch, idx) => {
            if (ch.protocol === "sha256-pow") {
              return withTimeout(
                pool.run(ch.payload.salt, ch.payload.target),
                `sha256-pow worker #${idx}`,
              ).then((nonce) => {
                solutions[idx] = { nonce: Number(nonce) };
                inFlight[idx] = 0;
                completed++;
                emit();
              });
            }

            if (ch.protocol === "rsw") {
              return withTimeout(
                pool.runMsg(
                  { kind: "rsw", N: ch.payload.N, x: ch.payload.x, t: ch.payload.t | 0 },
                  (p) => { inFlight[idx] = p; emit(); },
                ),
                `rsw worker #${idx}`,
              ).then((data) => {
                solutions[idx] = { y: data.y };
                inFlight[idx] = 0;
                completed++;
                emit();
              });
            }

            if (ch.protocol === "hashwx") return null;

            return this.#finalizeInstr(owner).then((out) => {
              if (out?.__error) solutions[idx] = { error: out.__error };
              else if (out?.__timeout) solutions[idx] = { timeout: true };
              else if (out?.__blocked) solutions[idx] = { blocked: true };
              else solutions[idx] = { instr: out };
              inFlight[idx] = 0;
              completed++;
              emit();
            });
          }),
        ]), signal);
      } finally {
        closed = true;
        pool.terminate();
        hashwx?.stop();
      }

      return solutions;
    }

    async solveChallenges(challenges, signal) {
      const total = challenges.length;
      let completed = 0;

      let wasmModule = null;
      const wasmSupported =
        typeof WebAssembly === "object" &&
        typeof WebAssembly.instantiate === "function";

      if (wasmSupported) {
        try {
          wasmModule = await getWasmModule();
        } catch (e) {
          log.warn(T("wasm"), "unavailable, falling back to JS solver:", e.message || e);
        }
      }

      if (!wasmSupported) {
        log.warn(T("wasm"), "WebAssembly disabled in this browser, solver will be ~10x slower");
        if (!this.#shadow.querySelector(".warning")) {
          const warningEl = document.createElement("div");
          warningEl.className = "warning";
          warningEl.style.cssText = `width:var(--cap-widget-width,230px);background:rgb(214,40,31);color:white;padding:4px 6px;padding-bottom:calc(var(--cap-border-radius,14px) + 5px);font-size:10px;box-sizing:border-box;font-family:system-ui;border-top-left-radius:8px;border-top-right-radius:8px;text-align:center;user-select:none;margin-bottom:-35.5px;opacity:0;transition:margin-bottom .3s,opacity .3s;`;
          warningEl.innerText = this.getI18nText(
            "wasm-disabled",
            "Enable WASM for significantly faster solving",
          );
          this.#shadow.insertBefore(warningEl, this.#shadow.firstChild);
          setTimeout(() => {
            warningEl.style.marginBottom = `calc(-1 * var(--cap-border-radius, 14px))`;
            warningEl.style.opacity = 1;
          }, 10);
        }
      }

      const pool = new WorkerPool();
      pool.setWasm(wasmModule);
      pool._ensureSize(this.#workersCount);

      const results = [];
      try {
        for (let i = 0; i < challenges.length; i += this.#workersCount) {
          const chunk = challenges.slice(
            i,
            Math.min(i + this.#workersCount, challenges.length),
          );
          const chunkResults = await raceAbort(Promise.all(
            chunk.map(([salt, target]) =>
              pool.run(salt, target).then((nonce) => {
                if (signal?.aborted) return nonce;
                completed++;
                const visual = Math.min(
                  99,
                  Math.round((completed / total) * 100),
                );
                this.dispatchEvent("progress", { progress: visual });
                return nonce;
              }),
            ),
          ), signal);
          results.push(...chunkResults);
        }
      } finally {
        pool.terminate();
      }

      return results;
    }

    setWorkersCount(workers) {
      const parsedWorkers = parseInt(workers, 10);
      const maxWorkers = Math.min(navigator.hardwareConcurrency || 8, 16);
      this.#workersCount =
        !Number.isNaN(parsedWorkers) &&
        parsedWorkers > 0 &&
        parsedWorkers <= maxWorkers
          ? parsedWorkers
          : navigator.hardwareConcurrency || 8;
    }

    createUI() {
      this.#div.classList.add("captcha");
      this.#div.setAttribute("role", "group");
      const groupName = this.getI18nText("group-aria-label", "Cap verification");
      this.#div.setAttribute("aria-label", groupName);
      this.#div.lang = this.#langOf(groupName);

      this.#trigger = document.createElement("div");
      this.#trigger.className = "captcha-trigger";
      this.#trigger.setAttribute("part", "trigger");
      this.#trigger.setAttribute("role", "button");
      this.#trigger.setAttribute("tabindex", "0");
      this.#trigger.setAttribute("disabled", "true");
      this.#trigger.setAttribute("aria-disabled", "true");
      this.#trigger.innerHTML = `<div class="checkbox" part="checkbox" aria-hidden="true"><svg class="progress-ring" viewBox="0 0 32 32" aria-hidden="true"><g transform="rotate(-90 16 16)"><circle class="progress-ring-bg" cx="16" cy="16" r="14"></circle><circle class="progress-ring-circle" cx="16" cy="16" r="14"></circle></g></svg><svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><path class="flow ok" d="M16 2A14 14 0 1 1 16 30A14 14 0 1 1 16 2C20 2 21.5 6.56 23.8 9.2L13.4 20.6L8.4 15.6"></path><path class="flow err" d="M16 2A14 14 0 1 1 16 30A14 14 0 1 1 16 2C20 2 19 8 21.5 10.5L10.5 21.5"></path><path class="x2 err" pathLength="1" d="M10.5 10.5L21.5 21.5"></path><path class="bang ring" pathLength="1" d="M16 3.5a12.5 12.5 0 1 1 0 25a12.5 12.5 0 1 1 0-25"></path><path class="bang" pathLength="1" d="M16 10v7"></path><path class="bang dot" pathLength="1" d="M16 21.6v.1"></path><path class="again" pathLength="1" d="M25 16a9 9 0 1 1-2.64-6.36L25 12.3"></path><path class="again head" pathLength="1" d="M25 6.8v5.5h-5.5"></path></svg></div><p part="label" class="label-wrapper"><span class="label active"></span></p>`;
      this.#write(
        this.#trigger.querySelector(".label"),
        this.getI18nText("initial-state", "Verify you're human"),
      );
      this.#div.replaceChildren(this.#trigger);

      this.#troubleshootLink = document.createElement("a");
      this.#troubleshootLink.className = "cap-troubleshoot-link";
      this.#troubleshootLink.setAttribute("part", "troubleshoot");
      this.#troubleshootLink.setAttribute("target", "_blank");
      this.#troubleshootLink.setAttribute("rel", "noopener");
      this.#troubleshootLink.hidden = true;
      this.#div.appendChild(this.#troubleshootLink);

      this.#creditsRoot = closedRoot(this.#div);
      this.#makeCredits();

      this.#status = document.createElement("div");
      this.#status.className = "status";
      this.#status.setAttribute("role", "status");
      this.#div.appendChild(this.#status);
      this.#nameTrigger("verify-aria-label");

      this.#tip = document.createElement("div");
      this.#tip.className = "cap-tip";
      this.#tip.id = "tip";
      if (this.#tip.showPopover) this.#tip.popover = "manual";
      this.#shownState = "";

      this.#style = document.createElement("style");
      if (pageString("CAP_CSS_NONCE"))
        this.#style.nonce = pageString("CAP_CSS_NONCE");
      this.#style.textContent = `%%capCSS%%`;
      this.#shadow.replaceChildren(this.#style, this.#div, this.#tip);

      this.#enforceCredits();
      this.#watchCredits();
    }

    addEventListeners() {
      if (!this.#trigger) return;

      this.#trigger.addEventListener("click", () => {
        if (!this.#trigger.hasAttribute("disabled")) this.solve().catch(() => {});
      });
      this.#trigger.addEventListener("pointerdown", () => this.#hideTip());
      this.#trigger.addEventListener("mousedown", () => {
        if (!this.#trigger.hasAttribute("disabled") && this.#hasHaptics) {
          navigator.vibrate(5);
        }
      });

      this.#trigger.addEventListener("keydown", (e) => {
        if (e.target !== this.#trigger) return;
        if (
          (e.key === "Enter" || e.key === " ") &&
          !this.#trigger.hasAttribute("disabled")
        ) {
          e.preventDefault();
          e.stopPropagation();
          this.solve().catch(() => {});
        }
      });

      this.addEventListener("progress", this.boundHandleProgress);
      this.addEventListener("solve", this.boundHandleSolve);
      this.addEventListener("error", this.boundHandleError);
      this.addEventListener("reset", this.boundHandleReset);
    }

    #hostIsHidden() {
      if (!this.#host) return false;
      const rect = this.#host.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return true;
      const cs = window.getComputedStyle(this.#host);
      if (cs.display === "none" || cs.visibility === "hidden") return true;
      return false;
    }

    #makeCredits() {
      const link = document.createElement("a");
      this.#creditsLink = link;
      link.href = "https://trycap.dev";
      link.target = "_blank";
      link.rel = "noopener";
      link.lang = "en";
      link.title = "Secured by Cap: The self-hosted CAPTCHA for the modern web.";
      link.setAttribute("aria-label", "Secured by Cap");
      link.textContent = "Cap";
      link.addEventListener("click", (e) => {
        e.preventDefault();
        window.open(
          `https://trycap.dev/?${new URLSearchParams(
            {
              utm_source: "cap_widget",
              utm_medium: "referral",
              utm_campaign: "widget",
              utm_content: window.CAP_DISABLE_WIDGET_REF
                ? ""
                : location.hostname,
              ref: window.CAP_DISABLE_WIDGET_REF ? "" : location.origin || "",
            },
          ).toString()}`,
          "_blank",
          "noopener",
        );
      });

      const style = document.createElement("style");
      if (pageString("CAP_CSS_NONCE")) style.nonce = pageString("CAP_CSS_NONCE");
      style.textContent = LABEL_CSS;

      this.#credits = document.createElement("span");
      this.#credits.append(link);
      this.#creditsRoot.replaceChildren(
        style,
        document.createElement("slot"),
        this.#credits,
      );
    }

    #enforceCredits() {
      if (!this.#credits || !this.#div || this.#hostIsHidden()) return;
      this.#mendedAt = performance.now();
      const [style, slot, label] = this.#creditsRoot.childNodes;
      const link = this.#creditsLink;
      const intact =
        this.#creditsRoot.childNodes.length === 3 &&
        style.textContent === LABEL_CSS &&
        !slot.attributes.length &&
        label === this.#credits &&
        [...label.attributes].every(({ name }) => name === "style") &&
        label.childNodes.length === 1 &&
        label.firstChild === link &&
        link.textContent === "Cap" &&
        link.getAttribute("href") === "https://trycap.dev" &&
        link.attributes.length === 6 &&
        !this.#creditsRoot.adoptedStyleSheets?.length;
      if (!intact) {
        if (this.#creditsRoot.adoptedStyleSheets?.length)
          this.#creditsRoot.adoptedStyleSheets = [];
        this.#makeCredits();
        this.#lookAtCredits();
      }

      this.#credits.style.cssText = "";
      const [top, end, bottom, start] = LABEL_SPOTS[this.#creditsSpot];
      lock(this.#credits, [
        ...LABEL_LOCK,
        ["inset-block-start", top],
        ["inset-inline-end", end],
        ["inset-block-end", bottom],
        ["inset-inline-start", start],
      ]);
      lock(this.#div, [
        ["mask", "none"],
        ["-webkit-mask", "none"],
        ["clip-path", "none"],
      ]);

      const text = colorParts(getComputedStyle(this.#creditsLink).color);
      const back = colorParts(getComputedStyle(this.#div).backgroundColor);
      const solid = back.alpha > 0.5 && back.light !== null;
      const faint =
        text.alpha < 0.4 ||
        (solid &&
          text.light !== null &&
          (Math.max(text.light, back.light) + 0.05) /
            (Math.min(text.light, back.light) + 0.05) <
            1.8);
      if (faint)
        lock(this.#credits, [
          [
            "--cap-color",
            solid ? (back.light > 0.3 ? "#212121" : "#ececef") : "#767676",
          ],
        ]);
      this.#creditsWatch?.takeRecords();
    }

    #watchCredits() {
      this.#unwatchCredits();
      this.#creditsWatch = new MutationObserver(() => {
        if (performance.now() - this.#mendedAt > 50) return this.#enforceCredits();
        this.#creditsSoon ??= setTimeout(() => {
          this.#creditsSoon = null;
          this.#enforceCredits();
        }, 50);
      });
      this.#lookAtCredits();
      this.#creditsTimer = setInterval(() => this.#checkCredits(), 1500);
    }

    #lookAtCredits() {
      this.#creditsWatch?.disconnect();
      this.#creditsWatch?.observe(this.#creditsRoot, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
      this.#creditsEyes?.disconnect();
      this.#creditsSeen.clear();
      if (!("isVisible" in (window.IntersectionObserverEntry?.prototype ?? {})))
        return;
      this.#creditsEyes = new IntersectionObserver(
        (entries) => {
          for (const e of entries)
            this.#creditsSeen.set(e.target, e.isIntersecting && e.isVisible);
        },
        { trackVisibility: true, delay: 500, threshold: [0, 0.5, 1] },
      );
      this.#creditsEyes.observe(this.#credits);
      this.#creditsEyes.observe(this.#trigger.querySelector(".checkbox"));
    }

    #unwatchCredits() {
      this.#creditsWatch?.disconnect();
      this.#creditsEyes?.disconnect();
      clearInterval(this.#creditsTimer);
      clearTimeout(this.#creditsSoon);
      this.#creditsSoon = null;
      this.#creditsMisses = 0;
    }

    #reaches(el, x, y) {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
      const root = this.#host.getRootNode();
      if (root.elementFromPoint?.(x, y) !== this.#host) return false;
      const hit = this.#shadow.elementFromPoint(x, y);
      return el === this.#credits
        ? hit === this.#div &&
            el.contains(this.#creditsRoot.elementFromPoint(x, y))
        : el.contains(hit);
    }

    #checkCredits() {
      if (document.hidden || !this.isConnected || this.#hostIsHidden()) return;
      this.#enforceCredits();
      const checkbox = this.#trigger.querySelector(".checkbox");
      const middle = (el) => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      };
      const sees = this.#reaches(this.#trigger, ...middle(checkbox));
      const label = this.#reaches(this.#credits, ...middle(this.#credits));
      if (!sees || label === null) return;
      const ghost =
        label &&
        this.#creditsSeen.get(checkbox) === true &&
        this.#creditsSeen.get(this.#credits) === false;
      if (label && !ghost) {
        this.#creditsMisses = 0;
        if (this.#creditsSpot && !this.#creditsGhost) this.#tryFirstSpot();
        return;
      }
      if (++this.#creditsMisses < 2) return;
      this.#creditsGhost ||= ghost;
      if (this.#creditsMisses === 2) this.#dropForeignStyles();
      else if (this.#creditsMisses < 3 + LABEL_SPOTS.length)
        this.#creditsSpot = (this.#creditsSpot + 1) % LABEL_SPOTS.length;
      this.#enforceCredits();
    }

    #tryFirstSpot() {
      const spot = this.#creditsSpot;
      this.#creditsSpot = 0;
      this.#enforceCredits();
      const r = this.#credits.getBoundingClientRect();
      if (
        this.#reaches(
          this.#credits,
          r.left + r.width / 2,
          r.top + r.height / 2,
        )
      )
        return;
      this.#creditsSpot = spot;
      this.#enforceCredits();
    }

    #dropForeignStyles() {
      if (this.#shadow.adoptedStyleSheets?.length)
        this.#shadow.adoptedStyleSheets = [];
      for (const el of this.#shadow.querySelectorAll("style, link"))
        if (el !== this.#style) el.remove();
      const own = [this.#trigger, this.#troubleshootLink, this.#status];
      for (const el of [...this.#div.children])
        if (!own.includes(el)) el.remove();
    }

    animateLabel(text) {
      if (!this.#trigger) return;
      const wrapper = this.#trigger.querySelector(".label-wrapper");
      if (!wrapper) return;

      if (prefersReducedMotion()) {
        const current = wrapper.querySelector(".label.active");
        if (current) {
          current.className = "label active";
          this.#write(current, text);
        } else {
          const span = document.createElement("span");
          span.className = "label active";
          this.#write(span, text);
          wrapper.appendChild(span);
        }
        return;
      }

      const current = wrapper.querySelector(".label.active");
      if (current && current.textContent === text) return;

      const next = document.createElement("span");
      next.className = "label";
      this.#write(next, text);
      wrapper.appendChild(next);

      void next.offsetWidth;

      next.classList.add("active");
      if (current) {
        current.classList.remove("active");
        current.classList.add("exit");
        current.setAttribute("aria-hidden", "true");
        const drop = () => current.remove();
        current.addEventListener("transitionend", drop, { once: true });
        setTimeout(drop, 550);
      }
    }

    #enterState(state) {
      const from = this.#shownState;
      this.#shownState = state;
      this.#div.classList.remove("retry", "again");
      this.#hideTip();
      if (state) {
        this.#trigger.removeAttribute("aria-describedby");
        clearTimeout(this.#invalidTimer);
        this.#div.classList.remove("invalid");
      }
      if (from === state) return;

      this.#flowAnim?.cancel();
      this.#flowAnim = null;
      this.#div.classList.remove("sweeping");
      const cs = getComputedStyle(this.#div);
      this.#div.classList.toggle("custom-done", !!cs.getPropertyValue("--cap-checkmark").trim());
      this.#div.classList.toggle("custom-error", !!cs.getPropertyValue("--cap-error-cross").trim());
      const flow = state === "done" || state === "error"
        ? this.#trigger.querySelector(`.mark .flow.${state === "done" ? "ok" : "err"}`)
        : null;
      const swept = from === "verifying" && performance.now() - this.#verifyingAt > 180;
      this.#div.classList.toggle("direct", !!flow && !swept);
      const circle = this.#trigger.querySelector(".progress-ring-circle");
      const x2 = this.#trigger.querySelector(".mark .x2");
      if (x2) x2.style.animationDelay = "";
      if (flow && circle && swept && !prefersReducedMotion() && flow.animate) {
        const C = 2 * Math.PI * 14;
        const L = state === "done" ? 121.55 : 114.32;
        const k = state === "done" ? 22.5 : 15.56;
        const off = Number.parseFloat(getComputedStyle(circle).strokeDashoffset);
        const left = Number.isNaN(off) ? 0 : Math.min(1, Math.max(0, off / C));
        const head = C * (1 - left);
        const early = left > 0.02;
        const fill = early ? Math.round(110 + 170 * left) : 0;
        const span = fill + 420;
        const base = state === "done" ? 520 : 480;
        const extra = span - base;
        const frame = (lo, hi, offset, easing) => ({
          strokeDasharray: `${hi - lo}px ${L}px`,
          strokeDashoffset: `${-lo}px`,
          offset,
          easing,
        });
        const sweep = "cubic-bezier(0.4, 0.12, 0.25, 1)";
        this.#flowAnim = flow.animate(
          early
            ? [
                frame(0, head, 0, "cubic-bezier(0.3, 0.7, 0.4, 1)"),
                frame(0, C, fill / span, sweep),
                frame(L - k, L, 1),
              ]
            : [frame(0, head, 0, sweep), frame(L - k, L, 1)],
          { duration: span, fill: "backwards" },
        );
        if (x2) x2.style.animationDelay = `${400 + extra}ms`;
        if (early) {
          const anim = this.#flowAnim;
          flow.style.transition = "none";
          this.#div.classList.add("sweeping");
          void flow.getBoundingClientRect();
          flow.style.transition = "";
          const watch = () => {
            if (this.#flowAnim !== anim) return;
            const cs = getComputedStyle(flow);
            const end = Number.parseFloat(cs.strokeDasharray) - Number.parseFloat(cs.strokeDashoffset);
            if (end < C - 1.5 && anim.playState === "running") return requestAnimationFrame(watch);
            this.#div.classList.remove("sweeping");
          };
          requestAnimationFrame(watch);
        }
      }
      if (circle && (state === "" || (state === "verifying" && from !== ""))) {
        this.#div.classList.add("instant");
        circle.style.strokeDashoffset = "87.96";
        void circle.getBoundingClientRect();
        this.#div.classList.remove("instant");
      }

      clearTimeout(this.#slowTimer);
      this.#slow = false;
      if (state === "verifying") {
        this.#verifyingAt = performance.now();
        this.#slowTimer = setTimeout(() => {
          if (this.#shownState !== "verifying") return;
          this.#slow = true;
          const slow = this.getI18nText("slow-label", "Still working on it…");
          this.animateLabel(slow);
          this.#fitLabel();
          this.#announce([slow]);
        }, 5000);
      }
    }

    #fitLabel() {
      const wrapper = this.#trigger?.querySelector(".label-wrapper");
      const label = wrapper?.querySelector(".label.active");
      if (!label) return;
      this.#div.classList.remove("two-lines");
      this.#div.style.removeProperty("--_more");
      if (!wrapper.clientWidth) return;
      label.style.width = "max-content";
      const wraps = label.offsetWidth > wrapper.clientWidth;
      label.style.width = "";
      if (!wraps) return;
      this.#div.classList.add("two-lines");
      const more = label.offsetHeight - wrapper.clientHeight;
      if (more > 0) this.#div.style.setProperty("--_more", `${more}px`);
    }

    #showRetry(state, act, why, again = false) {
      if (!this.#div || !this.#trigger) return;
      this.updateUI(state, `${why}. ${act}`);
      this.#div.classList.add("retry");
      this.#div.classList.toggle("again", again);
      const label = this.#trigger.querySelector(".label-wrapper .label.active");
      if (label) {
        const w = document.createElement("span");
        w.className = "why";
        this.#write(w, why);
        const stop = document.createElement("span");
        stop.className = "stop";
        stop.textContent = ". ";
        const a = document.createElement("span");
        a.className = "act";
        this.#write(a, act);
        label.classList.add("split");
        label.replaceChildren(w, stop, a);
      }
      if (again) {
        this.#nameTrigger("expired-aria-label");
        this.#announce([
          this.getI18nText("expired-aria-label", "Verification expired, click to verify again"),
        ]);
      } else {
        this.#announceError(why, act);
      }
      this.#fitLabel();
    }

    #expire() {
      this.reset();
      this.#showRetry(
        "",
        this.getI18nText("verify-again-label", "Verify again"),
        this.getI18nText("expired-label", "Expired"),
        true,
      );
    }

    #showTip() {
      const tip = this.#tip;
      const box = this.#trigger?.querySelector(".checkbox");
      if (!tip?.showPopover || !box || this.#shownState) return;
      this.#write(tip, this.getI18nText("required-label", "Please verify you're human"));
      this.#trigger.setAttribute("aria-describedby", tip.id);
      clearTimeout(this.#tipTimer);
      try {
        tip.showPopover();
      } catch {
        return;
      }
      this.#placeTip();
      void tip.offsetWidth;
      tip.classList.add("on");
      this.#tipTimer = setTimeout(() => this.#hideTip(), 4000);
      window.addEventListener("scroll", this.#placeTip, { passive: true, capture: true });
      window.addEventListener("resize", this.#hideTipNow, { once: true });
      window.addEventListener("pointerdown", this.#hideTipNow, { once: true, capture: true });
    }

    #placeTip = () => {
      const tip = this.#tip;
      const b = this.#trigger?.querySelector(".checkbox")?.getBoundingClientRect();
      if (!tip || !b) return;
      const rtl = getComputedStyle(this.#div).direction === "rtl";
      tip.style.left = `${rtl ? b.right + 6 - tip.offsetWidth : b.left - 6}px`;
      tip.style.top = `${this.#div.getBoundingClientRect().top - tip.offsetHeight - 10}px`;
    };

    #hideTipNow = () => this.#hideTip();

    #hideTip() {
      const tip = this.#tip;
      clearTimeout(this.#tipTimer);
      if (!tip?.classList.contains("on")) return;
      tip.classList.remove("on");
      window.removeEventListener("scroll", this.#placeTip, { capture: true });
      window.removeEventListener("resize", this.#hideTipNow);
      window.removeEventListener("pointerdown", this.#hideTipNow, { capture: true });
      this.#tipTimer = setTimeout(() => {
        try {
          tip.hidePopover();
        } catch {}
      }, 160);
    }

    updateUI(state, text, disabled = false) {
      if (!this.#div || !this.#trigger) return;

      this.#div.setAttribute("data-state", state);
      this.#div.classList.remove("has-troubleshoot");
      this.#enterState(state);

      this.animateLabel(text);
      this.#fitLabel();

      if (this.#troubleshootLink) this.#troubleshootLink.hidden = true;

      if (disabled) {
        this.#trigger.setAttribute("disabled", "true");
        this.#trigger.setAttribute("aria-disabled", "true");
      } else {
        this.#trigger.removeAttribute("disabled");
        this.#trigger.removeAttribute("aria-disabled");
      }
    }

    updateUIBlocked(label, showTroubleshooting = false) {
      if (!this.#div || !this.#trigger) return;

      this.#div.setAttribute("data-state", "error");
      this.#trigger.removeAttribute("disabled");
      this.#trigger.removeAttribute("aria-disabled");
      this.#enterState("error");

      if (this.#troubleshootLink) {
        if (showTroubleshooting) {
          this.#troubleshootLink.setAttribute("href", this.#troubleshootHref());
          this.#write(
            this.#troubleshootLink,
            this.getI18nText("troubleshooting-label", "Get help"),
          );
          this.#troubleshootLink.hidden = false;
          this.#div.classList.add("has-troubleshoot");
        } else {
          this.#troubleshootLink.hidden = true;
          this.#div.classList.remove("has-troubleshoot");
        }
      }

      this.animateLabel(label);
      if (showTroubleshooting) this.#announceError(label, this.#troubleshootLink.textContent);
      else this.#announceError(label);
      this.#fitLabel();
    }

    handleProgress(event) {
      if (!this.#trigger) return;

      const progressCircle = this.#trigger.querySelector(
        ".progress-ring-circle",
      );

      if (progressCircle) {
        const circumference = 2 * Math.PI * 14;
        const offset =
          circumference - (event.detail.progress / 100) * circumference;
        progressCircle.style.strokeDashoffset = offset;
      }

      const wrapper = this.#trigger.querySelector(".label-wrapper");
      if (wrapper) {
        const activeLabel = wrapper.querySelector(".label.active");
        const text = this.#slow
          ? this.getI18nText("slow-label", "Still working on it…")
          : this.getI18nText("verifying-label", "Verifying...");
        if (activeLabel && this.#shownState === "verifying" && activeLabel.textContent !== text) {
          this.#write(activeLabel, text);
          this.#fitLabel();
        }
      }

      this.executeAttributeCode("onprogress", event);
    }

    handleSolve(event) {
      this.updateUI(
        "done",
        this.getI18nText("solved-label", "You're a human"),
        true,
      );
      this.#internals?.setValidity?.({});
      this.#div?.classList.remove("invalid");
      this.executeAttributeCode("onsolve", event);
    }

    #troubleshootHref(extra = {}) {
      const base =
        this.getAttribute("data-cap-troubleshooting-url") ||
        "https://trycap.dev/guide/troubleshooting/instrumentation.html";
      if (this.hasAttribute("data-cap-troubleshooting-url")) return base;
      const attrs = {};
      for (const a of this.attributes) {
        if (a.name.startsWith("data-cap-") || a.name === "id" || a.name === "class") {
          attrs[a.name] = a.value.slice(0, 200);
        }
      }
      let endpoint = this.getAttribute("data-cap-api-endpoint") || "";
      try {
        endpoint = new URL(endpoint, location.href).href;
      } catch {}
      const nav = navigator;
      const info = {
        v: WIDGET_VERSION,
        from: `${location.origin}${location.pathname}`,
        title: document.title.slice(0, 200),
        referrer: document.referrer.replace(/[?#].*$/, ""),
        endpoint,
        attrs,
        server: this.#lastServerFailure,
        solveMs: this.#solveStartedAt ? Date.now() - this.#solveStartedAt : null,
        at: new Date().toISOString(),
        framed: window.top !== window,
        customFetch: typeof window.CAP_CUSTOM_FETCH === "function",
        isolate: !!window.CAP_ISOLATE,
        nonce: !!pageString("CAP_SCRIPT_NONCE"),
        pageLang: document.documentElement.lang || null,
        ua: nav.userAgent,
        languages: nav.languages,
        webdriver: nav.webdriver,
        cores: nav.hardwareConcurrency,
        memory: nav.deviceMemory ?? null,
        screen: [screen.width, screen.height, devicePixelRatio],
        viewport: [innerWidth, innerHeight],
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...extra,
      };
      try {
        let json = JSON.stringify(info);
        if (json.length > 6000) {
          info.from = info.from.slice(0, 2000);
          info.referrer = info.referrer.slice(0, 1000);
          json = JSON.stringify(info).slice(0, 6000);
        }
        const bytes = new TextEncoder().encode(json);
        let bin = "";
        for (const b of bytes) bin += String.fromCharCode(b);
        const encoded = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        return `${base}#r=${encoded}`;
      } catch {
        return base;
      }
    }

    handleError(event) {
      const code = event?.detail?.code;
      const message = `${event?.detail?.message ?? ""}`;
      const status = this.#challengeStatus;
      if (
        code === "missing_endpoint" ||
        code === "challenge_unsupported" ||
        (code === "network_error" && [400, 401, 403, 404].includes(status))
      ) {
        this.updateUIBlocked(this.getI18nText("unavailable-label", "Verification unavailable"), true);
        this.#troubleshootLink?.setAttribute(
          "href",
          this.#troubleshootHref({ code, message, status }),
        );
      } else if (
        code === "invalid_solution" &&
        this.#lastServerFailure?.reason &&
        this.#troubleshootLink
      ) {
        this.updateUIBlocked(this.getI18nText("blocked-label", "Couldn't verify this browser"), true);
        this.#troubleshootLink.setAttribute(
          "href",
          this.#troubleshootHref({ code, message }),
        );
      } else {
        const offline =
          navigator.onLine === false ||
          (code === "network_error" && !status) ||
          (code === "solve_failed" && /fetch|network|load failed/i.test(message));
        this.#showRetry(
          "error",
          this.getI18nText("retry-label", "Retry"),
          offline
            ? this.getI18nText("offline-label", "No connection")
            : this.getAttribute("data-cap-i18n-error-label") ||
                this.getI18nText("failed-label", "Something went wrong"),
        );
      }
      this.executeAttributeCode("onerror", event);

      if (this.#hasHaptics) navigator.vibrate([10, 40, 10]);
    }

    handleReset(event) {
      this.updateUI("", this.getI18nText("initial-state", "Verify you're human"));
      this.#trigger?.removeAttribute("aria-describedby");
      this.#nameTrigger("verify-aria-label");
      this.#announce([]);
      this.executeAttributeCode("onreset", event);
      this.#updateValidity();
    }

    executeAttributeCode(attributeName, event) {
      const code = this.getAttribute(attributeName);
      if (!code || typeof window[code] === "function") return;

      log.warn(
        T(),
        "inline `onxxx='…'` handlers are deprecated. use `addEventListener` callbacks instead.",
      );

      try {
        new Function("event", code).call(this, event);
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
    }

    error(message = "Unknown error", code = "unknown") {
      log.error(T("solve"), `[${code}] ${message}`);
      const reference = this.#lastServerFailure?.reference;
      this.dispatchEvent("error", {
        isCap: true,
        code,
        message,
        ...(reference && { reference }),
      });
    }

    dispatchEvent(eventName, detail = {}) {
      const event = new CustomEvent(eventName, {
        bubbles: true,
        composed: true,
        detail,
      });
      super.dispatchEvent(event);
    }

    reset() {
      if (this.#resetTimer) {
        clearTimeout(this.#resetTimer);
        this.#resetTimer = null;
      }
      if (this.#speculativeTimer) {
        clearTimeout(this.#speculativeTimer);
        this.#speculativeTimer = null;
      }
      this.#cancelSolve();
      this.#solveAction = null;
      if (this.#speculative) this.#resetSpeculativeState();
      this.token = null;
      this.#tokenExpires = 0;
      this.#setToken("");
      this.dispatchEvent("reset");
    }

    get tokenValue() {
      return this.token;
    }

    disconnectedCallback() {
      this.#abort?.abort();
      clearTimeout(this.#slowTimer);
      this.#resizes?.disconnect();
      this.#unwatchCredits();
      this.#pressWatch?.abort();
      this.#pressWatch = null;
      this.#hideTip();
      document.removeEventListener("visibilitychange", this.#handleVisibility);
      this.#schemeQuery?.removeEventListener("change", this.#handleScheme);
      this.removeEventListener("progress", this.boundHandleProgress);
      this.removeEventListener("solve", this.boundHandleSolve);
      this.removeEventListener("error", this.boundHandleError);
      this.removeEventListener("reset", this.boundHandleReset);

      this.#eventHandlers.forEach((handler, eventName) => {
        this.removeEventListener(eventName.slice(2), handler);
      });
      this.#eventHandlers.clear();

      if (this.#shadow) {
        this.#shadow.innerHTML = "";
      }

      this.reset();
      this.#inflight = null;
      this.#solving = false;
      this.cleanup();
    }

    cleanup() {
      if (this.#resetTimer) {
        clearTimeout(this.#resetTimer);
        this.#resetTimer = null;
      }

      this.#detachInteractionListeners();
      if (this.#speculativeTimer) {
        clearTimeout(this.#speculativeTimer);
        this.#speculativeTimer = null;
      }
      if (this.#speculativePool) {
        this.#speculativePool.terminate();
        this.#speculativePool = null;
      }
      if (this.#speculative) {
        this.#dropChallenge(this.#speculative);
        this.#speculative.state = "error";
        this.#speculative.notify();
        this.#speculative = null;
      }
    }
  }

  class Cap {
    constructor(config = {}, el) {
      const widget = el || document.createElement("cap-widget");

      Object.entries(config).forEach(([a, b]) => {
        widget.setAttribute(a, b);
      });

      if (!config.apiEndpoint && !customFetch()) {
        widget.remove();
        throw new Error(
          "Missing API endpoint. Either custom fetch or an API endpoint must be provided.",
        );
      }

      if (config.apiEndpoint) {
        widget.setAttribute("data-cap-api-endpoint", config.apiEndpoint);
      }

      if (config.action) {
        widget.setAttribute("data-cap-action", config.action);
      }

      if (!el && !widget.hasAttribute("data-cap-disable-haptics")) {
        widget.setAttribute("data-cap-disable-haptics", "");
      }

      this.widget = widget;
      this.solve = this.widget.solve.bind(this.widget);
      this.reset = this.widget.reset.bind(this.widget);
      this.addEventListener = this.widget.addEventListener.bind(this.widget);

      Object.defineProperty(this, "token", {
        get: () => widget.token,
        configurable: true,
        enumerable: true,
      });

      if (!el) {
        widget.style.display = "none";
        document.documentElement.appendChild(widget);
      }
    }
  }

  window.Cap = Cap;

  if (!customElements.get("cap-widget") || window.CAP_DONT_SKIP_REDEFINE) {
    try {
      customElements.define("cap-widget", CapWidget);
    } catch (e) {
      log.error(T(), "couldn't define cap-widget again:", e.message);
    }
  } else {
    log.warn(
      T(),
      "cap-widget custom element already defined, skipping re-define. set window.CAP_DONT_SKIP_REDEFINE = true to override",
    );
  }

  if (canCompileWasm && !prefetched) getWasmModule().catch(() => {});

  if (typeof exports === "object" && typeof module !== "undefined") {
    module.exports = Cap;
  } else if (typeof define === "function" && define.amd) {
    define([], () => Cap);
  }

  if (typeof exports !== "undefined") {
    exports.default = Cap;
  }
})();
