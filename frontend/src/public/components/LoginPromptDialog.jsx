import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { accountApi } from "../../account/accountApi.js";
import { withReturnTo } from "../../account/returnPath.js";

export function LoginPromptDialog({ onAuthenticated, onClose, returnTo, title, description, loginLabel, api = accountApi }) {
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const openerRef = useRef(document.activeElement);
  const cancelledRef = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    const opener = openerRef.current;
    dialogRef.current?.querySelector("input")?.focus();
    function onKeyDown(event) {
      if (event.key === "Escape") { cancelledRef.current = true; onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...dialogRef.current?.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); opener?.focus?.(); };
  }, [onClose]);
  async function submit(event) {
    event.preventDefault(); setSubmitting(true); setError("");
    try {
      const customer = await api.login({ email: email.trim().toLowerCase(), password, rememberMe: false });
      if (!cancelledRef.current) await onAuthenticated?.(customer);
    }
    catch { setError("Sign in failed. Check your email and password."); }
    finally { setSubmitting(false); }
  }
  return createPortal(
    <div className="account-prompt-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { cancelledRef.current = true; onClose(); } }}>
      <section aria-describedby="account-prompt-description" aria-labelledby="account-prompt-title" aria-modal="true" className="account-prompt-dialog" ref={dialogRef} role="dialog">
        <h2 id="account-prompt-title">{title}</h2><p id="account-prompt-description">{description}</p>
        <form onSubmit={submit}><label>Email<input autoComplete="email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label><label>Password<input autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>{error && <p role="alert">{error}</p>}<button className="public-landing-button" disabled={submitting} type="submit">{submitting ? "Signing in…" : loginLabel}</button></form>
        <div><a href={withReturnTo("/account/register", returnTo)}>Create account</a><a href={withReturnTo("/account/forgot-password", returnTo)}>Forgot password?</a><button ref={closeRef} type="button" onClick={() => { cancelledRef.current = true; onClose(); }}>×</button></div>
      </section>
    </div>, document.body,
  );
}
