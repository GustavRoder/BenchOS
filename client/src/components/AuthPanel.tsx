import { useState } from "react";

type AuthPanelProps = {
  onLogin: (email: string, password: string) => Promise<void>;
  onForgotPassword?: (email: string) => Promise<void>;
  onRequestSignup: (payload: { name: string; initials: string; email: string }) => Promise<void>;
  status?: string | null;
};

export default function AuthPanel({ onLogin, onForgotPassword, onRequestSignup, status }: AuthPanelProps) {
  const [mode, setMode] = useState<"signin" | "request">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPasswordPending, setForgotPasswordPending] = useState(false);
  const [requestName, setRequestName] = useState("");
  const [requestInitials, setRequestInitials] = useState("");
  const [requestEmail, setRequestEmail] = useState("");
  const [requestPending, setRequestPending] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === "request") {
      if (requestPending) return;
      setRequestPending(true);
      try {
        await onRequestSignup({
          name: requestName.trim(),
          initials: requestInitials.trim().toUpperCase(),
          email: requestEmail.trim()
        });
      } finally {
        setRequestPending(false);
      }
      return;
    }
    await onLogin(email, password);
  };

  const handleForgotPassword = async () => {
    if (mode !== "signin") return;
    if (!onForgotPassword || forgotPasswordPending) return;
    setForgotPasswordPending(true);
    try {
      await onForgotPassword(email);
    } finally {
      setForgotPasswordPending(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <p className="eyebrow">BenchOS</p>
        <h1>{mode === "signin" ? "Sign in" : "Request access"}</h1>
        <p>{mode === "signin" ? "Access your BenchOS workspace securely." : "Submit your details for administrator approval."}</p>
        <form className="auth-form" onSubmit={handleSubmit}>
          {mode === "signin" ? (
            <>
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <div className="auth-form-actions">
                <button className="primary" type="submit">
                  Sign in
                </button>
                <button
                  className="ghost auth-reset-button"
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={forgotPasswordPending}
                >
                  {forgotPasswordPending ? "Sending..." : "Forgot password?"}
                </button>
                <button
                  className="ghost auth-reset-button"
                  type="button"
                  onClick={() => {
                    setRequestEmail(email);
                    setMode("request");
                  }}
                >
                  Request access
                </button>
              </div>
            </>
          ) : (
            <>
              <input
                type="text"
                placeholder="Full name"
                value={requestName}
                onChange={(event) => setRequestName(event.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Initials (e.g. LF)"
                value={requestInitials}
                onChange={(event) => setRequestInitials(event.target.value.toUpperCase())}
                required
              />
              <input
                type="email"
                placeholder="Email"
                value={requestEmail}
                onChange={(event) => setRequestEmail(event.target.value)}
                required
              />
              <div className="auth-form-actions">
                <button className="primary" type="submit" disabled={requestPending}>
                  {requestPending ? "Submitting..." : "Submit request"}
                </button>
                <button
                  className="ghost auth-reset-button"
                  type="button"
                  onClick={() => setMode("signin")}
                  disabled={requestPending}
                >
                  Back to sign in
                </button>
              </div>
            </>
          )}
        </form>
        {status ? <p className="status">{status}</p> : null}
      </div>
    </div>
  );
}
