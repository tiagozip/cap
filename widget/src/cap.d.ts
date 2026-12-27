declare global {
  interface Window {
    CAP_CUSTOM_FETCH?: typeof fetch;
    CAP_CUSTOM_WASM_URL?: string;
    CAP_CUSTOM_HASHWX_URL?: string;
    CAP_PAKO_URL?: string;
    CAP_CSS_NONCE?: string;
    CAP_SCRIPT_NONCE?: string;
    CAP_ISOLATE?: boolean;
    CAP_LANG?: string;
    CAP_DISABLE_HAPTICS?: boolean;
    CAP_DISABLE_WIDGET_REF?: boolean;
    CAP_DONT_SKIP_REDEFINE?: boolean;
    CAP_DEBUG?: boolean;
    CAP_SILENT?: boolean;
    Cap: typeof Cap;
  }
}

interface CapProgressEventDetail {
  progress: number;
}

interface CapSolveEventDetail {
  token: string;
}

type CapErrorCode =
  | "missing_endpoint"
  | "network_error"
  | "challenge_parse_error"
  | "challenge_unsupported"
  | "solve_failed"
  | "instr_timeout"
  | "instr_blocked"
  | "instr_csp_blocked"
  | "instr_natives_tampered"
  | "instr_env_failed"
  | "instr_script_failed"
  | "redeem_failed"
  | "invalid_solution"
  | "invalid_expires"
  | "unknown";

interface CapSolveError extends Error {
  code: CapErrorCode;
}

interface CapErrorEventDetail {
  isCap: boolean;
  code: CapErrorCode;
  message: string;
  reference?: string;
}

interface CapProgressEvent extends CustomEvent {
  detail: CapProgressEventDetail;
}

interface CapSolveEvent extends CustomEvent {
  detail: CapSolveEventDetail;
}

interface CapErrorEvent extends CustomEvent {
  detail: CapErrorEventDetail;
}

interface CapResetEvent extends CustomEvent {
  detail: Record<string, never>;
}

interface SolveResult {
  success: boolean;
  token: string;
}

interface CapConfig {
  apiEndpoint?: string;
  action?: string;
  "data-cap-api-endpoint"?: string;
  "data-cap-action"?: string;
  "data-cap-worker-count"?: string | number;
  "data-cap-hidden-field-name"?: string;
  "data-cap-lang"?: string;
  "data-cap-i18n-initial-state"?: string;
  "data-cap-i18n-group-aria-label"?: string;
  "data-cap-i18n-verifying-label"?: string;
  "data-cap-i18n-solved-label"?: string;
  "data-cap-i18n-error-label"?: string;
  "data-cap-i18n-verify-aria-label"?: string;
  "data-cap-i18n-verifying-aria-label"?: string;
  "data-cap-i18n-verified-aria-label"?: string;
  "data-cap-i18n-error-aria-label"?: string;
  "data-cap-i18n-wasm-disabled"?: string;
  "data-cap-i18n-required-label"?: string;
  "data-cap-i18n-troubleshooting-label"?: string;
  "data-cap-i18n-csp-error-label"?: string;
  "data-cap-i18n-blocked-label"?: string;
  "data-cap-i18n-instr-error-label"?: string;
  "data-cap-i18n-unavailable-label"?: string;
  "data-cap-i18n-slow-label"?: string;
  "data-cap-i18n-retry-label"?: string;
  "data-cap-i18n-verify-again-label"?: string;
  "data-cap-i18n-expired-label"?: string;
  "data-cap-i18n-offline-label"?: string;
  "data-cap-i18n-timeout-label"?: string;
  "data-cap-i18n-failed-label"?: string;
  "data-cap-i18n-expired-aria-label"?: string;
  "data-cap-troubleshooting-url"?: string;
  "data-cap-theme"?: "light" | "dark";
  "data-cap-disable-haptics"?: boolean | "";
  required?: boolean | "";
  onsolve?: string;
  onprogress?: string;
  onreset?: string;
  onerror?: string;
}

interface CapWidget extends HTMLElement {
  readonly token: string | null;
  readonly tokenValue: string | null;

  solve(options?: { action?: string }): Promise<SolveResult>;
  reset(): void;
  setWorkersCount(workers: number): void;

  addEventListener(type: "progress", listener: (event: CapProgressEvent) => void): void;
  addEventListener(type: "solve", listener: (event: CapSolveEvent) => void): void;
  addEventListener(type: "error", listener: (event: CapErrorEvent) => void): void;
  addEventListener(type: "reset", listener: (event: CapResetEvent) => void): void;
  addEventListener(type: string, listener: EventListener): void;

  removeEventListener(type: "progress", listener: (event: CapProgressEvent) => void): void;
  removeEventListener(type: "solve", listener: (event: CapSolveEvent) => void): void;
  removeEventListener(type: "error", listener: (event: CapErrorEvent) => void): void;
  removeEventListener(type: "reset", listener: (event: CapResetEvent) => void): void;
  removeEventListener(type: string, listener: EventListener): void;
}

declare class Cap {
  readonly widget: CapWidget;
  readonly token: string | null;

  constructor(config?: CapConfig, el?: CapWidget);

  solve(options?: { action?: string }): Promise<SolveResult>;
  reset(): void;

  addEventListener(type: "progress", listener: (event: CapProgressEvent) => void): void;
  addEventListener(type: "solve", listener: (event: CapSolveEvent) => void): void;
  addEventListener(type: "error", listener: (event: CapErrorEvent) => void): void;
  addEventListener(type: "reset", listener: (event: CapResetEvent) => void): void;
  addEventListener(type: string, listener: EventListener): void;
}

declare global {
  interface HTMLElementTagNameMap {
    "cap-widget": CapWidget;
  }
}

export {
  type Cap,
  type CapWidget,
  type CapConfig,
  type CapProgressEvent,
  type CapSolveEvent,
  type CapErrorEvent,
  type CapErrorCode,
  type CapSolveError,
  type CapResetEvent,
  type SolveResult,
};

export default Cap;
