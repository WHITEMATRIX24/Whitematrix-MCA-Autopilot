import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";

export type AccountRole = "employee" | "ca";
export type AuthMode = "login" | "signup" | "forgot";

export interface LoginPayload {
  role: AccountRole;
  username: string;
  password: string;
}

export interface CreateAccountPayload {
  role: AccountRole;
  fullName: string;
  username: string;
  password: string;
}

export interface OtpVerifyPayload {
  role: AccountRole;
  email: string;
  otp: string;
}

export interface LoginPageProps {
  defaultRole?: AccountRole;
  defaultMode?: AuthMode;
  /** Shown under the card, for example to say that sample data is in use. */
  notice?: string;
  /** What people sign in with. */
  usernameLabel?: string;
  /** The next account created runs the app and can sign in at once, so the page opens on Create Account. */
  firstAccount?: boolean;
  onRoleChange?: (role: AccountRole) => void;
  onLogin?: (payload: LoginPayload) => void | Promise<void>;
  /** Return a message to show it when the request is accepted. */
  onCreateAccount?: (payload: CreateAccountPayload) => void | string | Promise<void | string>;
  onForgotPassword?: (context: { role: AccountRole; username: string }) => void | Promise<void>;
  onSendOtp?: (context: { role: AccountRole; email: string }) => void | Promise<void>;
  onVerifyOtp?: (payload: OtpVerifyPayload) => void | Promise<void>;
}

interface RippleItem {
  id: number;
  x: number;
  y: number;
  size: number;
}

type SubmitPhase = "idle" | "submitting" | "success";

const LOGIN_PAGE_STYLES = `
  .wm-login-root,
  .wm-login-root *,
  .wm-login-root *::before,
  .wm-login-root *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  .wm-login-root {
    --bg-1: #6f93ad;
    --bg-2: #4e6f88;
    --bg-3: #283f54;
    --card-bg: #ffffff;
    --card-shadow:
      0 -8px 26px -14px rgba(10, 24, 40, 0.28),
      0 32px 54px -14px rgba(8, 20, 34, 0.62),
      0 16px 26px -8px rgba(8, 20, 34, 0.42),
      0 4px 10px -2px rgba(8, 20, 34, 0.26);
    --header-1: #31537c;
    --header-2: #27456a;
    --header-border: #1f3958;
    --header-ink: #f8fbfe;
    --role-track: #f1f5f9;
    --role-border: #dde4ec;
    --role-ink: #465a70;
    --divider: #c7d2de;
    --footer-divider: #c7d2de;
    --focus-bar: #2b4c74;
    --icon: #56687c;
    --icon-muted: #56687c;
    --input-ink: #162638;
    --placeholder: #5f7185;
    --hover-bg: #f1f5f9;
    --caps-ink: #2b4c74;
    --fold: #162b44;
    --ribbon-1: #325580;
    --ribbon-2: #27456a;
    --ribbon-ink: #f8fbfe;
    --footer-ink: #56687c;
    --link-ink: #2b4c74;
    --link-hover: #19324f;
    --err-bg: #fef2f2;
    --err-border: #fecaca;
    --err-ink: #b91c1c;
    --ok-bg: #eff6ff;
    --ok-border: #bfdbfe;
    --ok-ink: #1e40af;

    color-scheme: light;
    position: relative;
    min-height: 100dvh;
    width: 100%;
    display: grid;
    place-items: center;
    padding: 36px 28px;
    background:
      radial-gradient(ellipse 68% 58% at 50% 42%, var(--bg-1) 0%, var(--bg-2) 56%, var(--bg-3) 100%);
    font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow-x: hidden;
  }

  .wm-login-root::before {
    content: "";
    position: fixed;
    inset: 0;
    pointer-events: none;
    background:
      radial-gradient(ellipse 95% 95% at 50% 48%, transparent 38%, rgba(8, 19, 32, 0.48) 100%),
      linear-gradient(180deg, rgba(12, 26, 42, 0.18) 0%, transparent 26%, rgba(8, 19, 32, 0.28) 100%);
  }

  .wm-bg {
    position: fixed;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 0;
    opacity: 0.95;
  }

  /* Each group is its own layer, so the browser moves it without redrawing the lines.
     The delays are staggered so the groups never all slow down to turn at once. */
  .wm-bg-lines {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    stroke-linecap: round;
    will-change: transform;
    animation: wmDrift 16s ease-in-out -2s infinite alternate;
  }

  .wm-bg-lines:nth-of-type(2) { --dx: 78px; --dy: 71px; }
  .wm-bg-lines:nth-of-type(3) { --dx: 84px; --dy: -88px; animation-duration: 13s; animation-delay: -9s; }
  .wm-bg-lines:nth-of-type(4) { --dx: -80px; --dy: -73px; animation-duration: 18s; animation-delay: -10s; }
  .wm-bg-lines:nth-of-type(5) { --dx: -90px; --dy: 86px; animation-duration: 14s; animation-delay: -13s; }

  @keyframes wmDrift {
    from { transform: translate3d(calc(var(--dx) * -1), calc(var(--dy) * -1), 0); }
    to { transform: translate3d(var(--dx), var(--dy), 0); }
  }

  /* Old and new text share one cell, so they cross-fade in place. */
  .wm-swap {
    display: grid;
    justify-items: center;
  }

  .wm-swap > * {
    grid-area: 1 / 1;
  }

  .wm-card-footer > .wm-swap {
    justify-items: stretch;
  }

  .wm-stage {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 380px;
    animation: wmCardEnter 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  @keyframes wmCardEnter {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .wm-notice {
    margin-top: 34px;
    text-align: center;
    font-size: 12.5px;
    line-height: 1.6;
    text-wrap: balance;
    color: #dbe7f2;
  }

  .wm-login-card {
    position: relative;
    width: 100%;
    background: var(--card-bg);
    border-radius: 6px;
    box-shadow: var(--card-shadow);
    transition: background-color 0.28s ease, box-shadow 0.28s ease;
  }

  .wm-login-card.shake {
    animation: wmCardShake 0.38s cubic-bezier(0.36, 0.07, 0.19, 0.97);
  }

  @keyframes wmCardShake {
    10%, 90% { transform: translateX(-3px); }
    20%, 80% { transform: translateX(5px); }
    30%, 50%, 70% { transform: translateX(-6px); }
    40%, 60% { transform: translateX(6px); }
  }

  .wm-card-header {
    background: linear-gradient(180deg, var(--header-1) 0%, var(--header-2) 100%);
    padding: 25px 24px 23px;
    text-align: center;
    border-bottom: 1px solid var(--header-border);
    border-radius: 6px 6px 0 0;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  .wm-card-header h1 {
    color: var(--header-ink);
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.22em;
    text-indent: 0.22em;
    text-transform: uppercase;
    line-height: 1.2;
  }

  .wm-role-section {
    padding: 20px 26px 4px;
  }

  .wm-role-toggle {
    position: relative;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    background: var(--role-track);
    border: 1px solid var(--role-border);
    border-radius: 4px;
    padding: 3px;
  }

  .wm-role-thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc(50% - 3px);
    background: linear-gradient(180deg, var(--ribbon-1) 0%, var(--ribbon-2) 100%);
    border-radius: 3px;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.14),
      0 2px 5px rgba(10, 22, 36, 0.26);
    transition: transform 0.46s cubic-bezier(0.4, 0, 0.12, 1);
    will-change: transform;
  }

  .wm-role-toggle[data-role="ca"] .wm-role-thumb {
    transform: translateX(100%);
  }

  .wm-role-btn {
    position: relative;
    z-index: 1;
    height: 36px;
    border: 0;
    background: transparent;
    color: var(--role-ink);
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
    border-radius: 3px;
    transition: color 0.46s cubic-bezier(0.4, 0, 0.12, 1);
  }

  .wm-role-btn[aria-checked="false"]:hover {
    color: var(--link-hover);
  }

  .wm-role-btn[aria-checked="true"] {
    color: var(--ribbon-ink);
  }

  .wm-role-btn:focus-visible {
    outline: 2px solid var(--focus-bar);
    outline-offset: 2px;
  }

  .wm-fields {
    padding: 8px 26px 22px;
  }

  .wm-field-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    height: 56px;
    border-bottom: 1px solid var(--divider);
  }

  .wm-field-row::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 2px;
    background: var(--focus-bar);
    transform: scaleX(0);
    transform-origin: center;
    transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .wm-field-row:focus-within::after {
    transform: scaleX(1);
  }

  .wm-field-row:has([aria-invalid="true"]) {
    --focus-bar: var(--err-ink);
    --icon: var(--err-ink);
    border-bottom-color: var(--err-ink);
  }

  .wm-field-icon {
    flex: none;
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    color: var(--icon);
    transition: color 0.2s ease;
  }

  .wm-field-row:focus-within .wm-field-icon {
    color: var(--focus-bar);
  }

  .wm-field-input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--input-ink);
    caret-color: var(--focus-bar);
    font: inherit;
    font-size: 15px;
    letter-spacing: 0.01em;
  }

  /* Browsers paint saved logins yellow or blue; keep the card's own colours. */
  .wm-field-input:autofill {
    box-shadow: inset 0 0 0 60px var(--card-bg);
    -webkit-text-fill-color: var(--input-ink);
  }

  .wm-login-root ::selection {
    background: #c9d9ea;
    color: var(--input-ink);
  }

  .wm-field-input::placeholder {
    color: var(--placeholder);
  }

  .wm-eye-toggle {
    flex: none;
    width: 40px;
    height: 40px;
    margin-right: -11px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--icon-muted);
    cursor: pointer;
    transition: color 0.2s ease, background-color 0.18s ease, transform 0.15s ease;
  }

  .wm-eye-toggle:hover,
  .wm-field-row:focus-within .wm-eye-toggle {
    color: var(--focus-bar);
  }

  .wm-eye-toggle:hover {
    background: var(--hover-bg);
  }

  .wm-eye-toggle:active {
    transform: scale(0.9);
  }

  .wm-eye-toggle:focus-visible {
    outline: 2px solid var(--focus-bar);
    outline-offset: 1px;
  }

  .wm-caps-hint {
    margin-top: 8px;
    text-align: right;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--caps-ink);
  }

  .wm-status-msg {
    margin-top: 12px;
    padding: 9px 12px;
    border-radius: 4px;
    font-size: 12.5px;
    line-height: 1.4;
    text-align: center;
  }

  .wm-status-msg.err {
    background: var(--err-bg);
    border: 1px solid var(--err-border);
    color: var(--err-ink);
  }

  .wm-status-msg.ok {
    background: var(--ok-bg);
    border: 1px solid var(--ok-border);
    color: var(--ok-ink);
  }

  .wm-ribbon-wrap {
    position: relative;
    z-index: 5;
    margin: 0 -22px;
  }

  .wm-ribbon-wrap::before,
  .wm-ribbon-wrap::after {
    content: "";
    position: absolute;
    bottom: -14px;
    width: 0;
    height: 0;
    border-style: solid;
    z-index: -1;
  }

  .wm-ribbon-wrap::before {
    left: 0;
    border-width: 14px 22px 0 0;
    border-color: var(--fold) transparent transparent transparent;
  }

  .wm-ribbon-wrap::after {
    right: 0;
    border-width: 14px 0 0 22px;
    border-color: var(--fold) transparent transparent transparent;
  }

  .wm-ribbon-btn {
    position: relative;
    overflow: hidden;
    width: 100%;
    height: 58px;
    border: 0;
    background: linear-gradient(180deg, var(--ribbon-1) 0%, var(--ribbon-2) 100%);
    color: var(--ribbon-ink);
    font: inherit;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.2em;
    text-indent: 0.2em;
    text-transform: uppercase;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.14),
      0 10px 20px -10px rgba(15, 34, 56, 0.55);
    transition: filter 0.18s ease, transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, background 0.3s ease;
  }

  .wm-ribbon-btn::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(
      110deg,
      transparent 25%,
      rgba(255, 255, 255, 0.28) 50%,
      transparent 75%
    );
    transform: translateX(-120%);
    pointer-events: none;
  }

  .wm-ribbon-btn.sweeping::after {
    animation: wmRibbonSweep 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }

  @keyframes wmRibbonSweep {
    from { transform: translateX(-120%); }
    to { transform: translateX(120%); }
  }

  .wm-ribbon-btn:hover:not(:disabled) {
    filter: brightness(1.07);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.2),
      0 14px 24px -10px rgba(15, 34, 56, 0.62);
  }

  .wm-ribbon-btn:active:not(:disabled) {
    filter: brightness(0.95);
    transform: translateY(2px) scale(0.992);
    box-shadow:
      inset 0 2px 4px rgba(12, 28, 46, 0.35),
      0 4px 10px -6px rgba(15, 34, 56, 0.5);
  }

  .wm-ribbon-btn:disabled {
    cursor: default;
  }

  .wm-ribbon-btn.is-success {
    background: linear-gradient(180deg, #2b7a69 0%, #206153 100%);
  }

  .wm-ribbon-btn:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: -4px;
  }

  .wm-btn-spinner {
    width: 17px;
    height: 17px;
    border: 2.2px solid rgba(248, 251, 254, 0.35);
    border-top-color: #f8fbfe;
    border-radius: 50%;
    animation: wmBtnSpin 0.65s linear infinite;
    text-indent: 0;
    flex: none;
  }

  @keyframes wmBtnSpin {
    to { transform: rotate(360deg); }
  }

  .wm-btn-check {
    width: 18px;
    height: 18px;
    flex: none;
    text-indent: 0;
    stroke-dasharray: 26;
    stroke-dashoffset: 26;
    animation: wmCheckDraw 0.38s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }

  @keyframes wmCheckDraw {
    to { stroke-dashoffset: 0; }
  }

  .wm-ripple {
    position: absolute;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.28);
    transform: scale(0);
    animation: wmRippleOut 0.55s ease-out forwards;
    pointer-events: none;
  }

  @keyframes wmRippleOut {
    to {
      transform: scale(3.2);
      opacity: 0;
    }
  }

  .wm-card-footer {
    padding: 19px 24px 21px;
    text-align: center;
    font-size: 13px;
    color: var(--footer-ink);
    display: grid;
    gap: 8px;
  }

  .wm-footer-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
  }

  .wm-forgot-inline {
    margin-top: 10px;
    display: flex;
    justify-content: flex-end;
    font-size: 12.5px;
  }

  .wm-footer-split {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px;
  }

  .wm-footer-divider {
    width: 44px;
    height: 1px;
    background: var(--footer-divider);
    margin: 1px auto;
  }

  .wm-forgot-link {
    position: relative;
    border: 0;
    background: transparent;
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: var(--link-ink);
    text-decoration: underline;
    text-decoration-color: rgba(43, 76, 116, 0.4);
    text-underline-offset: 4px;
    cursor: pointer;
    transition: color 0.18s ease, text-decoration-color 0.18s ease;
  }

  /* A larger tap area than the text itself. */
  .wm-forgot-link::before {
    content: "";
    position: absolute;
    inset: -12px -6px;
  }

  .wm-forgot-link:hover {
    color: var(--link-hover);
    text-decoration-color: currentColor;
  }

  .wm-forgot-link:focus-visible {
    outline: 2px solid var(--focus-bar);
    outline-offset: 2px;
    border-radius: 2px;
  }

  .wm-otp-btn {
    flex: none;
    height: 30px;
    padding: 0 11px;
    border: 1px solid var(--focus-bar);
    border-radius: 3px;
    background: transparent;
    color: var(--focus-bar);
    font: inherit;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.18s ease, color 0.18s ease, opacity 0.18s ease;
  }

  .wm-otp-btn:hover:not(:disabled) {
    background: var(--focus-bar);
    color: #f8fbfe;
  }

  .wm-otp-btn:disabled {
    opacity: 0.55;
    border-color: var(--divider);
    color: var(--footer-ink);
    cursor: default;
  }

  .wm-otp-btn:focus-visible {
    outline: 2px solid var(--focus-bar);
    outline-offset: 2px;
  }

  .wm-otp-input {
    letter-spacing: 0.24em;
    font-variant-numeric: tabular-nums;
  }

  .wm-otp-input::placeholder {
    letter-spacing: 0.01em;
  }

  .wm-otp-meta {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--footer-ink);
  }

  .wm-otp-timer {
    font-weight: 600;
    color: var(--focus-bar);
    font-variant-numeric: tabular-nums;
  }

  .wm-otp-subtitle {
    font-size: 13px;
    line-height: 1.45;
    color: var(--footer-ink);
    text-align: center;
    margin-bottom: 10px;
  }

  .wm-recovery {
    margin-top: 10px;
  }

  .wm-otp-subtitle strong {
    color: var(--input-ink);
    font-weight: 600;
    word-break: break-all;
  }

  @media (max-width: 440px) {
    /* Bring the lines in from the sides, which a narrow screen would crop. */
    .wm-bg-lines:nth-of-type(-n + 3) {
      left: 50%;
    }
    .wm-bg-lines:nth-of-type(n + 4) {
      left: -50%;
    }
    /* iPhones zoom the page when a field's text is under 16px. */
    .wm-field-input {
      font-size: 16px;
    }
    .wm-login-root {
      padding: 28px 20px;
    }
    .wm-role-section {
      padding: 16px 20px 4px;
    }
    .wm-fields {
      padding: 8px 20px 18px;
    }
    .wm-ribbon-wrap {
      margin: 0 -12px;
    }
    .wm-ribbon-wrap::before {
      border-width: 10px 12px 0 0;
      bottom: -10px;
    }
    .wm-ribbon-wrap::after {
      border-width: 10px 0 0 12px;
      bottom: -10px;
    }
    .wm-ribbon-btn {
      height: 54px;
      font-size: 15px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .wm-login-root *,
    .wm-login-root *::before,
    .wm-login-root *::after {
      animation: none !important;
      transition: none !important;
    }
  }
`;

/** A row that opens and closes. Every row uses the same spring, so the card resizes as one piece. */
function Reveal({ children }: { children: React.ReactNode }) {
  const present = useIsPresent();
  const still = useReducedMotion();
  const size = still ? { duration: 0 } : { type: "spring" as const, visualDuration: 0.5, bounce: 0 };
  return (
    <motion.div
      style={{ display: "flow-root" }}
      inert={!present}
      initial={{ height: 0, opacity: 0, overflow: "clip" }}
      animate={{
        height: "auto",
        opacity: 1,
        transition: { height: size, opacity: still ? size : { duration: 0.34, delay: 0.12 } },
        transitionEnd: { overflow: "visible" },
      }}
      exit={{
        height: 0,
        opacity: 0,
        overflow: "clip",
        transition: { height: size, opacity: { duration: still ? 0 : 0.2 }, overflow: { duration: 0 } },
      }}
    >
      {children}
    </motion.div>
  );
}

function SwapItem({ children }: { children: React.ReactNode }) {
  const present = useIsPresent();
  const still = useReducedMotion();
  return (
    <motion.div
      inert={!present}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: still ? 0 : 0.32, delay: still ? 0 : 0.1 } }}
      exit={{ opacity: 0, transition: { duration: still ? 0 : 0.18 } }}
    >
      {children}
    </motion.div>
  );
}

/** Cross-fades its content whenever `id` changes. */
function Swap({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div className="wm-swap">
      <AnimatePresence initial={false}>
        <SwapItem key={id}>{children}</SwapItem>
      </AnimatePresence>
    </div>
  );
}

function DriftingLines({ children }: { children: React.ReactNode }) {
  return (
    <svg className="wm-bg-lines" viewBox="0 0 1440 810" preserveAspectRatio="xMidYMid slice">
      {children}
    </svg>
  );
}

export function LoginPage({
  defaultRole = "employee",
  defaultMode = "login",
  notice,
  usernameLabel = "Username",
  firstAccount = false,
  onRoleChange,
  onLogin,
  onCreateAccount,
  onForgotPassword,
  onSendOtp,
  onVerifyOtp,
}: LoginPageProps) {
  const [role, setRole] = useState<AccountRole>(defaultRole);
  const [mode, setMode] = useState<AuthMode>(defaultMode);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [forgotStep, setForgotStep] = useState<"email" | "otp">("email");
  const [otp, setOtp] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [status, setStatus] = useState<{ kind: "err" | "ok"; text: string; field?: string } | null>(null);
  const [phase, setPhase] = useState<SubmitPhase>("idle");
  const [sweeping, setSweeping] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [ripples, setRipples] = useState<RippleItem[]>([]);

  const fullNameRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);
  const timersRef = useRef<number[]>([]);

  function scheduleTimeout(fn: () => void, ms: number) {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }

  function clearTimers() {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }

  const title =
    mode === "signup" ? "Create Account" : mode === "forgot" ? (forgotStep === "otp" ? "Enter OTP" : "Forgot Password") : "Login";

  useEffect(() => {
    document.title = title;
  }, [title]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const id = window.setTimeout(() => {
      setOtpCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [otpCooldown]);

  useEffect(() => {
    return () => clearTimers();
  }, []);

  useEffect(() => {
    setRole(defaultRole);
  }, [defaultRole]);

  useEffect(() => {
    if (firstAccount) switchMode("signup");
  }, [firstAccount]);

  function triggerShake() {
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  }

  function switchMode(nextMode: AuthMode) {
    clearTimers();
    setMode(nextMode);
    setForgotStep("email");
    setStatus(null);
    setPassword("");
    setConfirmPassword("");
    setOtp("");
    setOtpSending(false);
    setOtpCooldown(0);
    setShowPasswords(false);
    setCapsLock(false);
    setPhase("idle");
    setSweeping(false);
    requestAnimationFrame(() => {
      if (nextMode === "signup") {
        fullNameRef.current?.focus();
      } else if (nextMode === "forgot") {
        emailRef.current?.focus();
      } else {
        usernameRef.current?.focus();
      }
    });
  }

  function handleRoleSelect(nextRole: AccountRole) {
    setRole(nextRole);
    onRoleChange?.(nextRole);
    setStatus(null);
  }

  function handleCapsCheck(e: React.KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === "function") {
      setCapsLock(e.getModifierState("CapsLock"));
    }
  }

  function handleButtonPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (phase !== "idle" || !submitBtnRef.current) return;
    const rect = submitBtnRef.current.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 0.6;
    const x = (e.clientX ? e.clientX - rect.left : rect.width / 2) - size / 2;
    const y = (e.clientY ? e.clientY - rect.top : rect.height / 2) - size / 2;
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev, { id, x, y, size }]);
    scheduleTimeout(() => {
      setRipples((prev) => prev.filter((item) => item.id !== id));
    }, 600);
  }

  async function handleForgotClick() {
    if (onForgotPassword) {
      try {
        await onForgotPassword({ role, username: username.trim() });
      } catch (err) {
        setStatus({
          kind: "err",
          text: err instanceof Error ? err.message : "Unable to start password recovery.",
        });
        return;
      }
    }
    if (!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username.trim())) {
      setEmail(username.trim());
    }
    switchMode("forgot");
  }

  async function handleSendOtp() {
    if (otpSending || otpCooldown > 0) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setStatus({ kind: "err", text: "Enter a valid email address.", field: "email" });
      triggerShake();
      emailRef.current?.focus();
      return;
    }

    setStatus(null);
    setOtpSending(true);
    try {
      if (onSendOtp) {
        await onSendOtp({ role, email: trimmedEmail });
      } else {
        await new Promise<void>((resolve) => {
          scheduleTimeout(resolve, 450);
        });
      }
      setOtpCooldown(120);
      setStatus({
        kind: "ok",
        text: `OTP sent to ${trimmedEmail}.`,
      });
      otpRef.current?.focus();
    } catch (err) {
      setStatus({
        kind: "err",
        text: err instanceof Error ? err.message : "Unable to send OTP.",
      });
      triggerShake();
    } finally {
      setOtpSending(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (phase !== "idle") return;

    const roleLabel = role === "ca" ? "CA" : "Employee";
    const trimmedName = fullName.trim();
    const trimmedUser = username.trim();
    const trimmedEmail = email.trim();
    const trimmedOtp = otp.trim();
    setStatus(null);

    if (mode === "forgot" && forgotStep === "email") {
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setStatus({ kind: "err", text: "Enter a valid email address.", field: "email" });
        triggerShake();
        emailRef.current?.focus();
        return;
      }

      setPhase("submitting");
      setSweeping(false);
      requestAnimationFrame(() => setSweeping(true));

      try {
        if (onSendOtp) {
          await onSendOtp({ role, email: trimmedEmail });
        } else {
          await new Promise<void>((resolve) => {
            scheduleTimeout(resolve, 550);
          });
        }
        setOtp("");
        setOtpCooldown(120);
        setPhase("idle");
        setSweeping(false);
        setForgotStep("otp");
        setStatus(null);
        requestAnimationFrame(() => otpRef.current?.focus());
      } catch (err) {
        setPhase("idle");
        setSweeping(false);
        setStatus({
          kind: "err",
          text: err instanceof Error ? err.message : "Unable to send OTP.",
        });
        triggerShake();
      }
      return;
    }

    if (mode === "forgot" && forgotStep === "otp") {
      if (!/^\d{6}$/.test(trimmedOtp)) {
        setStatus({ kind: "err", text: "Enter the 6-digit OTP.", field: "otp" });
        triggerShake();
        otpRef.current?.focus();
        return;
      }
    } else if (mode === "signup") {
      if (!trimmedName) {
        setStatus({ kind: "err", text: "Enter your full name.", field: "fullName" });
        triggerShake();
        fullNameRef.current?.focus();
        return;
      }
      if (!trimmedUser) {
        setStatus({ kind: "err", text: `Enter your ${usernameLabel.toLowerCase()}.`, field: "username" });
        triggerShake();
        usernameRef.current?.focus();
        return;
      }
      if (password.length < 12) {
        setStatus({ kind: "err", text: "Password must be at least 12 characters.", field: "password" });
        triggerShake();
        passwordRef.current?.focus();
        return;
      }
      if (password !== confirmPassword) {
        setStatus({ kind: "err", text: "Passwords do not match.", field: "confirmPassword" });
        triggerShake();
        confirmPasswordRef.current?.focus();
        return;
      }
    } else {
      if (!trimmedUser) {
        setStatus({ kind: "err", text: `Enter your ${usernameLabel.toLowerCase()}.`, field: "username" });
        triggerShake();
        usernameRef.current?.focus();
        return;
      }
      if (!password) {
        setStatus({ kind: "err", text: "Enter your password.", field: "password" });
        triggerShake();
        passwordRef.current?.focus();
        return;
      }
    }

    setPhase("submitting");
    setSweeping(false);
    requestAnimationFrame(() => setSweeping(true));

    try {
      if (mode === "forgot" && onVerifyOtp) {
        await onVerifyOtp({
          role,
          email: trimmedEmail,
          otp: trimmedOtp,
        });
      } else if (mode === "signup" && onCreateAccount) {
        const message = await onCreateAccount({
          role,
          fullName: trimmedName,
          username: trimmedUser,
          password,
        });
        if (message) setStatus({ kind: "ok", text: message });
      } else if (mode === "login" && onLogin) {
        await onLogin({
          role,
          username: trimmedUser,
          password,
        });
      } else {
        await new Promise<void>((resolve) => {
          scheduleTimeout(resolve, 700);
        });
      }

      setPhase("success");
      setPassword("");
      setConfirmPassword("");

      if ((mode === "login" && !onLogin) || (mode === "signup" && !onCreateAccount) || (mode === "forgot" && !onVerifyOtp)) {
        setStatus({
          kind: "ok",
          text:
            mode === "forgot"
              ? `OTP verified for ${trimmedEmail} (preview) — ready to connect to your reset endpoint.`
              : mode === "signup"
                ? `${roleLabel} account created (preview) — ready to connect to your backend.`
                : `Logged in as ${roleLabel} (preview) — ready to connect to your auth endpoint.`,
        });
      }

      scheduleTimeout(() => {
        setPhase("idle");
        setSweeping(false);
      }, 2200);
    } catch (err) {
      setPhase("idle");
      setSweeping(false);
      setStatus({
        kind: "err",
        text: err instanceof Error ? err.message : "Authentication failed.",
      });
      triggerShake();
    }
  }

  const otpTimerLabel = `${String(Math.floor(otpCooldown / 60)).padStart(2, "0")}:${String(otpCooldown % 60).padStart(2, "0")}`;

  const buttonText =
    phase === "submitting"
      ? mode === "signup"
        ? firstAccount ? "Creating" : "Sending"
        : mode === "forgot" && forgotStep === "email"
          ? "Sending"
          : "Verifying"
      : phase === "success"
        ? mode === "signup"
          ? firstAccount ? "Created" : "Sent"
          : mode === "forgot"
            ? "Verified"
            : "Success"
        : mode === "signup"
          ? "Create Account"
          : mode === "forgot"
            ? forgotStep === "email"
              ? "Confirm"
              : "Verify OTP"
            : "Login";

  return (
    <div className="wm-login-root">
      <style>{LOGIN_PAGE_STYLES}</style>

      <div className="wm-bg" aria-hidden="true">
        {/* Both ends of every line fade out. */}
        <svg width="0" height="0" style={{ position: "absolute" }}>
          {(["up", "down"] as const).map((dir) => (
            <linearGradient key={dir} id={`wm-line-${dir}`} x1="0" y1={dir === "up" ? 1 : 0} x2="1" y2={dir === "up" ? 0 : 1}>
              <stop offset="0" stopColor="#e0effc" stopOpacity="0" />
              <stop offset="0.18" stopColor="#e0effc" />
              <stop offset="0.82" stopColor="#e0effc" />
              <stop offset="1" stopColor="#e0effc" stopOpacity="0" />
            </linearGradient>
          ))}
        </svg>
        <DriftingLines>
          {/* Left parallel diagonal bundle (bottom-left to top-center-left) */}
          <line x1="-80" y1="620" x2="520" y2="-40" stroke="url(#wm-line-up)" strokeOpacity="0.79" strokeWidth="1.62" />
          <line x1="-58" y1="636" x2="542" y2="-24" stroke="url(#wm-line-up)" strokeOpacity="0.54" strokeWidth="1.25" />
          <line x1="-38" y1="650" x2="562" y2="-10" stroke="url(#wm-line-up)" strokeOpacity="0.45" strokeWidth="1.19" />
          <line x1="-18" y1="664" x2="582" y2="4" stroke="url(#wm-line-up)" strokeOpacity="0.40" strokeWidth="1.12" />
          <line x1="2" y1="678" x2="602" y2="18" stroke="url(#wm-line-up)" strokeOpacity="0.34" strokeWidth="1.06" />
          <line x1="22" y1="692" x2="622" y2="32" stroke="url(#wm-line-up)" strokeOpacity="0.28" strokeWidth="1.00" />
          <line x1="42" y1="706" x2="642" y2="46" stroke="url(#wm-line-up)" strokeOpacity="0.24" strokeWidth="0.94" />
        </DriftingLines>
        <DriftingLines>
          {/* Left accent rays & dashed line */}
          <line x1="-40" y1="420" x2="260" y2="110" stroke="url(#wm-line-up)" strokeOpacity="0.95" strokeWidth="1.75" />
          <line
            x1="-30"
            y1="210"
            x2="240"
            y2="510"
            stroke="url(#wm-line-down)"
            strokeOpacity="0.59"
            strokeWidth="1.25"
            strokeDasharray="4 5"
          />
          <line x1="-20" y1="360" x2="350" y2="820" stroke="url(#wm-line-down)" strokeOpacity="0.65" strokeWidth="1.38" />
          <line x1="150" y1="840" x2="460" y2="510" stroke="url(#wm-line-up)" strokeOpacity="0.69" strokeWidth="1.50" />
        </DriftingLines>
        <DriftingLines>
          {/* Right parallel diagonal bundle (bottom-right to mid/top-right) */}
          <line x1="980" y1="840" x2="1520" y2="250" stroke="url(#wm-line-up)" strokeOpacity="0.79" strokeWidth="1.62" />
          <line x1="1002" y1="852" x2="1542" y2="262" stroke="url(#wm-line-up)" strokeOpacity="0.54" strokeWidth="1.25" />
          <line x1="1024" y1="864" x2="1564" y2="274" stroke="url(#wm-line-up)" strokeOpacity="0.45" strokeWidth="1.19" />
          <line x1="1046" y1="876" x2="1586" y2="286" stroke="url(#wm-line-up)" strokeOpacity="0.40" strokeWidth="1.12" />
          <line x1="1068" y1="888" x2="1608" y2="298" stroke="url(#wm-line-up)" strokeOpacity="0.34" strokeWidth="1.06" />
          <line x1="1090" y1="900" x2="1630" y2="310" stroke="url(#wm-line-up)" strokeOpacity="0.28" strokeWidth="1.00" />
          <line x1="1112" y1="912" x2="1652" y2="322" stroke="url(#wm-line-up)" strokeOpacity="0.24" strokeWidth="0.94" />
        </DriftingLines>
        <DriftingLines>
          {/* Right accent rays & dashed line */}
          <line
            x1="1110"
            y1="290"
            x2="1440"
            y2="-30"
            stroke="url(#wm-line-up)"
            strokeOpacity="0.70"
            strokeWidth="1.38"
            strokeDasharray="4 5"
          />
          <line x1="1180" y1="160" x2="1490" y2="470" stroke="url(#wm-line-down)" strokeOpacity="0.59" strokeWidth="1.31" />
          <line x1="1220" y1="310" x2="1480" y2="30" stroke="url(#wm-line-up)" strokeOpacity="0.56" strokeWidth="1.25" />
          <line x1="1120" y1="830" x2="1420" y2="510" stroke="url(#wm-line-up)" strokeOpacity="0.87" strokeWidth="1.69" />
          <line x1="1260" y1="180" x2="1120" y2="340" stroke="url(#wm-line-up)" strokeOpacity="0.40" strokeWidth="1.12" />
        </DriftingLines>
      </div>

      <main className="wm-stage">
        <div
          className={`wm-login-card${shaking ? " shake" : ""}`}
          data-mode={mode}
          onAnimationEnd={(e) => {
            if (e.animationName === "wmCardShake") setShaking(false);
          }}
        >
          <header className="wm-card-header">
            <Swap id={title}>
              <h1>{title}</h1>
            </Swap>
          </header>

          <form onSubmit={handleSubmit} onInput={() => status?.field && setStatus(null)} noValidate>
            <AnimatePresence initial={false}>
              {mode !== "forgot" && !(firstAccount && mode === "signup") && (
                <Reveal key="role">
                  <div className="wm-role-section">
                    <div className="wm-role-toggle" role="radiogroup" aria-label="Account role" data-role={role}>
                      <span className="wm-role-thumb" aria-hidden="true" />
                      <button
                        type="button"
                        className="wm-role-btn"
                        role="radio"
                        aria-checked={role === "employee"}
                        onClick={() => handleRoleSelect("employee")}
                      >
                        Employee
                      </button>
                      <button
                        type="button"
                        className="wm-role-btn"
                        role="radio"
                        aria-checked={role === "ca"}
                        onClick={() => handleRoleSelect("ca")}
                      >
                        CA
                      </button>
                    </div>
                  </div>
                </Reveal>
              )}
            </AnimatePresence>

            <div className="wm-fields">
              <AnimatePresence initial={false}>
                {mode === "forgot" && forgotStep === "email" && (
                  <Reveal key="email">
                    <div className="wm-field-row wm-recovery">
                      <span className="wm-field-icon" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm0 4.24-7.4 4.62a1.15 1.15 0 0 1-1.2 0L4 8.24V6.4l8 5 8-5v1.84Z" />
                        </svg>
                      </span>
                      <input
                        ref={emailRef}
                        name="email"
                        aria-invalid={status?.field === "email" || undefined}
                        type="email"
                        className="wm-field-input"
                        placeholder="Email Address"
                        aria-label="Email Address"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </Reveal>
                )}
                {mode === "forgot" && forgotStep === "otp" && (
                  <Reveal key="otp">
                    <p className="wm-otp-subtitle wm-recovery">
                      OTP sent to <strong>{email.trim()}</strong>
                    </p>

                    <div className="wm-field-row">
                      <span className="wm-field-icon" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12 2 4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3Zm0 10.99h6c-.47 3.71-2.82 7.02-6 8.03V13H6V6.3l6-2.25v8.94Z" />
                        </svg>
                      </span>
                      <input
                        ref={otpRef}
                        name="otp"
                        aria-invalid={status?.field === "otp" || undefined}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        className="wm-field-input wm-otp-input"
                        placeholder="Enter 6-digit OTP"
                        aria-label="One-time password"
                        autoComplete="one-time-code"
                        required
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      />
                    </div>

                    <div className="wm-otp-meta" aria-live="polite">
                      {otpCooldown > 0 ? (
                        <>
                          <span>
                            Expires in <strong className="wm-otp-timer">{otpTimerLabel}</strong>
                          </span>
                          <button type="button" className="wm-forgot-link" disabled style={{ opacity: 0.5, cursor: "default" }}>
                            Resend OTP
                          </button>
                        </>
                      ) : (
                        <>
                          <span>Didn&apos;t receive the code?</span>
                          <button type="button" className="wm-forgot-link" disabled={otpSending} onClick={() => void handleSendOtp()}>
                            {otpSending ? "Sending..." : "Resend OTP"}
                          </button>
                        </>
                      )}
                    </div>
                  </Reveal>
                )}
                {mode === "signup" && (
                  <Reveal key="full-name">
                    <div className="wm-field-row">
                      <span className="wm-field-icon" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            fillRule="evenodd"
                            d="M5 5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5Zm3.75 3.25a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8ZM5.5 15.75c0-1.5 1.5-2.5 3.25-2.5s3.25 1 3.25 2.5H5.5Zm8.75-6.5h4v1.5h-4v-1.5Zm0 4h4v1.5h-4v-1.5Z"
                          />
                        </svg>
                      </span>
                      <input
                        ref={fullNameRef}
                        name="fullName"
                        aria-invalid={status?.field === "fullName" || undefined}
                        type="text"
                        className="wm-field-input"
                        placeholder="Full Name"
                        aria-label="Full Name"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                  </Reveal>
                )}

                {mode !== "forgot" && (
                  <Reveal key="credentials">
                    <div className="wm-field-row">
                      <span className="wm-field-icon" aria-hidden="true">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2.25c-4.55 0-8.25 2.38-8.25 5.31 0 .52.42.94.94.94h14.62c.52 0 .94-.42.94-.94 0-2.93-3.7-5.31-8.25-5.31Z" />
                        </svg>
                      </span>
                      <input
                        ref={usernameRef}
                        name="username"
                        aria-invalid={status?.field === "username" || undefined}
                        type="text"
                        className="wm-field-input"
                        placeholder={usernameLabel}
                        aria-label={usernameLabel}
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        autoFocus
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                      />
                    </div>

                    <div className="wm-field-row">
                      <span className="wm-field-icon" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-7-2a2 2 0 1 1 4 0v2h-4V7Zm3 8.72V17a1 1 0 1 1-2 0v-1.28a1.75 1.75 0 1 1 2 0Z" />
                        </svg>
                      </span>
                      <input
                        ref={passwordRef}
                        name="password"
                        aria-invalid={status?.field === "password" || undefined}
                        type={showPasswords ? "text" : "password"}
                        className="wm-field-input"
                        placeholder="Password"
                        aria-label="Password"
                        autoComplete={mode === "signup" ? "new-password" : "current-password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={handleCapsCheck}
                        onKeyUp={handleCapsCheck}
                        onBlur={() => setCapsLock(false)}
                      />
                      <button
                        type="button"
                        className="wm-eye-toggle"
                        aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                        aria-pressed={showPasswords}
                        title="Show / hide password"
                        onClick={() => setShowPasswords((prev) => !prev)}
                      >
                        {showPasswords ? (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        ) : (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
                            <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
                            <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
                            <path d="m2 2 20 20" />
                          </svg>
                        )}
                      </button>
                    </div>
                  </Reveal>
                )}

                {mode === "login" && (
                  <Reveal key="forgot-link">
                    <div className="wm-forgot-inline">
                      <button type="button" className="wm-forgot-link" onClick={() => void handleForgotClick()}>
                        Forgot Password?
                      </button>
                    </div>
                  </Reveal>
                )}

                {mode === "signup" && (
                  <Reveal key="confirm">
                    <div className="wm-field-row">
                      <span className="wm-field-icon" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            fillRule="evenodd"
                            d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-7-2a2 2 0 1 1 4 0v2h-4V7Zm1.3 10.9-2.4-2.4 1.05-1.05 1.35 1.35 2.95-2.95 1.05 1.05-4 4Z"
                          />
                        </svg>
                      </span>
                      <input
                        ref={confirmPasswordRef}
                        name="confirmPassword"
                        aria-invalid={status?.field === "confirmPassword" || undefined}
                        type={showPasswords ? "text" : "password"}
                        className="wm-field-input"
                        placeholder="Confirm Password"
                        aria-label="Confirm Password"
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        onKeyDown={handleCapsCheck}
                        onKeyUp={handleCapsCheck}
                        onBlur={() => setCapsLock(false)}
                      />
                    </div>
                  </Reveal>
                )}

                {capsLock && mode !== "forgot" && (
                  <Reveal key="caps">
                    <div className="wm-caps-hint" aria-live="polite">
                      Caps Lock is on
                    </div>
                  </Reveal>
                )}

                {status && (
                  <Reveal key={`status-${status.text}`}>
                    <div className={`wm-status-msg ${status.kind}`} role="alert">
                      {status.text}
                    </div>
                  </Reveal>
                )}
              </AnimatePresence>
            </div>

            <div className="wm-ribbon-wrap">
              <button
                ref={submitBtnRef}
                type="submit"
                disabled={phase !== "idle"}
                onPointerDown={handleButtonPointerDown}
                className={`wm-ribbon-btn${sweeping ? " sweeping" : ""}${phase === "success" ? " is-success" : ""}`}
              >
                {phase === "submitting" && <span className="wm-btn-spinner" aria-hidden="true" />}
                {phase === "success" && (
                  <svg
                    className="wm-btn-check"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                )}
                <Swap id={title}>{buttonText}</Swap>
                {ripples.map((r) => (
                  <span
                    key={r.id}
                    className="wm-ripple"
                    style={{
                      width: r.size,
                      height: r.size,
                      left: r.x,
                      top: r.y,
                    }}
                    aria-hidden="true"
                  />
                ))}
              </button>
            </div>
          </form>

          <footer className="wm-card-footer">
            <Swap id={title}>
              {mode === "login" ? (
                <div className="wm-footer-row">
                  <span>New here?</span>
                  <button type="button" className="wm-forgot-link" onClick={() => switchMode("signup")}>
                    Create Account
                  </button>
                </div>
              ) : mode === "forgot" ? (
                forgotStep === "otp" ? (
                  <div className="wm-footer-split">
                    <button
                      type="button"
                      className="wm-forgot-link"
                      onClick={() => {
                        setForgotStep("email");
                        setOtp("");
                        setOtpCooldown(0);
                        setStatus(null);
                        requestAnimationFrame(() => emailRef.current?.focus());
                      }}
                    >
                      Change Email
                    </button>
                    <button type="button" className="wm-forgot-link" onClick={() => switchMode("login")}>
                      Back to Login
                    </button>
                  </div>
                ) : (
                  <div className="wm-footer-row">
                    <span>Remember your password?</span>
                    <button type="button" className="wm-forgot-link" onClick={() => switchMode("login")}>
                      Back to Login
                    </button>
                  </div>
                )
              ) : (
                <div className="wm-footer-row">
                  <span>Already have an account?</span>
                  <button type="button" className="wm-forgot-link" onClick={() => switchMode("login")}>
                    Login
                  </button>
                </div>
              )}
            </Swap>
          </footer>
        </div>
        {notice && <p className="wm-notice">{notice}</p>}
      </main>
    </div>
  );
}

export default LoginPage;
