import "cap-widget";
import type { CapWidget } from "cap-widget";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "cap-widget": React.DetailedHTMLProps<
        React.HTMLAttributes<CapWidget>,
        CapWidget
      >;
    }
  }
}

type Challenge = { id: string; methods: string[]; sent?: "email" | "sms" };
type Answer = {
  error?: string;
  email?: string;
  challenge?: Challenge;
  confirm?: boolean;
  held?: boolean;
  sent?: boolean | string;
  changed?: boolean;
  done?: "login" | "password";
};
type Field = {
  name: string;
  label: string;
  type: string;
  autoComplete: string;
};

const { endpoint } = await fetch("/api/config").then((r) => r.json());

const post = (path: string, body: object): Promise<Answer> =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json());

const emailField = {
  name: "email",
  label: "Email",
  type: "email",
  autoComplete: "username",
};
const passwordField = {
  name: "password",
  label: "Password",
  type: "password",
  autoComplete: "current-password",
};

const labels: Record<string, string> = {
  totp: "Authenticator app",
  email_code: "Email",
  sms_code: "Text message",
};

function CapForm({
  path,
  fields,
  submit,
  onAnswer,
}: {
  path: string;
  fields: Field[];
  submit: string;
  onAnswer: (answer: Answer) => void;
}) {
  const widget = useRef<CapWidget>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    const cap = widget.current;
    if (!cap) return;
    setBusy(true);
    try {
      const { token } = await cap.solve();
      const answer = await post(path, { ...data, token });
      setError(answer.error ?? "");
      if (!answer.error) onAnswer(answer);
    } catch {
      setError("The captcha couldn't finish, try again");
    } finally {
      cap.reset();
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit}>
      {fields.map((f) => (
        <label key={f.name}>
          {f.label}
          <input
            name={f.name}
            type={f.type}
            autoComplete={f.autoComplete}
            required
          />
        </label>
      ))}
      <cap-widget ref={widget} data-cap-api-endpoint={endpoint} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Checking" : submit}
      </button>
    </form>
  );
}

function StepUp({
  challenge,
  onDone,
}: {
  challenge: Challenge;
  onDone: (a: Answer) => void;
}) {
  const methods = [
    ...new Set(
      challenge.methods.map((m) => (m === "email_link" ? "email_code" : m)),
    ),
  ].filter((m) => m in labels);
  const first = challenge.sent ? `${challenge.sent}_code` : methods[0];
  const [method, setMethod] = useState(first);
  const [sent, setSent] = useState(challenge.sent ? first : "");
  const [error, setError] = useState("");

  if (!method) return <p>This account has no method the example supports.</p>;

  const send = async () => {
    const answer = await post("/api/stepup/send", { id: challenge.id, method });
    setError(answer.error ?? "");
    if (!answer.error) setSent(method);
  };

  const verify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = new FormData(e.currentTarget).get("code");
    const answer = await post("/api/stepup/verify", {
      id: challenge.id,
      method,
      code,
    });
    setError(answer.error ?? "");
    if (!answer.error) onDone(answer);
  };

  return (
    <>
      <h1>Confirm it's you</h1>
      {method === "totp" || sent === method ? (
        <form onSubmit={verify}>
          <p>
            {method === "totp"
              ? "Enter the code from your authenticator app."
              : method === "sms_code"
                ? "We texted you a code. It's in the server console."
                : "We emailed you a code and a link. Both are in the server console."}
          </p>
          <label>
            Code
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
            />
          </label>
          <button type="submit">Continue</button>
        </form>
      ) : (
        <button type="button" onClick={send}>
          {method === "sms_code" ? "Text me a code" : "Email me a code"}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {methods.length > 1 && (
        <div className="methods">
          {methods
            .filter((m) => m !== method)
            .map((m) => (
              <button
                key={m}
                type="button"
                className="quiet"
                onClick={() => setMethod(m)}
              >
                Use {labels[m]?.toLowerCase()}
              </button>
            ))}
        </div>
      )}
    </>
  );
}

function App() {
  const [email, setEmail] = useState<string | null>(null);
  const [view, setView] = useState("login");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/me")
      .then((r) => r.json())
      .then((me) => setEmail(me.email));
  }, []);

  const onAnswer = (answer: Answer) => {
    setMessage("");
    if (answer.challenge) return setChallenge(answer.challenge);
    setChallenge(null);
    if (answer.email && answer.done !== "password") setEmail(answer.email);
    if (answer.changed || answer.done === "password")
      setMessage("Your password changed.");
    if (answer.confirm)
      setMessage("Open the confirmation link from the server console.");
    if (answer.held)
      setMessage(
        "We already sent you a link. Use that one, or sign in with your password.",
      );
    else if (answer.sent)
      setMessage(
        "If that email has an account, the link is in the server console.",
      );
  };

  if (challenge)
    return (
      <section>
        <StepUp key={challenge.id} challenge={challenge} onDone={onAnswer} />
      </section>
    );

  if (email)
    return (
      <section>
        <h1>Signed in as {email}</h1>
        {message && <output>{message}</output>}
        <CapForm
          path="/api/password"
          submit="Change password"
          onAnswer={onAnswer}
          fields={[
            { ...passwordField, name: "current", label: "Current password" },
            {
              ...passwordField,
              name: "next",
              label: "New password",
              autoComplete: "new-password",
            },
          ]}
        />
        <button
          type="button"
          className="quiet"
          onClick={() => post("/api/logout", {}).then(() => setEmail(null))}
        >
          Sign out
        </button>
      </section>
    );

  return (
    <section>
      <nav>
        {[
          ["login", "Sign in"],
          ["magic", "Email me a link"],
          ["signup", "Create account"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={view === id ? "" : "quiet"}
            onClick={() => {
              setView(id);
              setMessage("");
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {message && <output>{message}</output>}
      {view === "login" && (
        <CapForm
          path="/api/login"
          submit="Sign in"
          fields={[emailField, passwordField]}
          onAnswer={onAnswer}
        />
      )}
      {view === "magic" && (
        <CapForm
          path="/api/magic"
          submit="Send link"
          fields={[emailField]}
          onAnswer={onAnswer}
        />
      )}
      {view === "signup" && (
        <CapForm
          path="/api/signup"
          submit="Create account"
          fields={[
            emailField,
            { ...passwordField, autoComplete: "new-password" },
          ]}
          onAnswer={onAnswer}
        />
      )}
    </section>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
