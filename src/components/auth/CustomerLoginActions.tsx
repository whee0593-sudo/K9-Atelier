"use client";

import { useState } from "react";
import { RecoveryCodeForm } from "@/components/auth/RecoveryCodeForm";
import { createImplicitAuthClient } from "@/lib/auth-implicit";
import { setRememberMePreference } from "@/lib/auth-remember";
import { createClient } from "@/lib/supabase/client";
import { ACCOUNT_FROZEN_MESSAGE } from "@/lib/auth/frozen-account";
import { authErrorMessage } from "@/lib/auth/login-errors";
import { sanitizeAuthRedirect } from "@/lib/auth-redirect";
import {
  bookingFieldClass,
  bookingLabelClass,
  bookingPrimaryBtnClass,
} from "@/components/booking/booking-ui";

type Props = {
  next?: string;
  bookingFlow?: boolean;
  adminFlow?: boolean;
  startWithReset?: boolean;
  startWithSignup?: boolean;
};

type Mode = "signin" | "signup" | "forgot";
type Step = "form" | "check-email";

const MIN_PASSWORD_LENGTH = 8;

async function isEmailFrozen(address: string) {
  try {
    const response = await fetch("/api/auth/frozen-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: address }),
    });
    const body = (await response.json()) as { frozen?: boolean };
    return body.frozen === true;
  } catch {
    return false;
  }
}

export function CustomerLoginActions({
  next,
  adminFlow,
  startWithReset = false,
  startWithSignup = false,
}: Props) {
  const destination = sanitizeAuthRedirect(next);
  const [mode, setMode] = useState<Mode>(
    startWithReset ? "forgot" : startWithSignup ? "signup" : "signin",
  );
  const [step, setStep] = useState<Step>("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState(false);

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setStep("form");
    setPassword("");
    setConfirmPassword("");
    setError(null);
  }

  async function handlePasswordSignIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    setRememberMePreference(rememberMe);
    if (await isEmailFrozen(email.trim())) {
      setLoading(false);
      setError(ACCOUNT_FROZEN_MESSAGE);
      return;
    }
    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    setLoading(false);

    if (signInError) {
      setError(authErrorMessage(signInError.message));
      return;
    }

    window.location.assign(destination);
  }

  async function handleSignUp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setLoading(false);
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    if (password !== confirmPassword) {
      setLoading(false);
      setError("Passwords do not match.");
      return;
    }

    const supabase = createImplicitAuthClient();
    const emailRedirectTo = `${window.location.origin}/auth/confirm`;
    const { error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo },
    });

    setLoading(false);

    if (signUpError) {
      setError(authErrorMessage(signUpError.message));
      return;
    }

    setPassword("");
    setConfirmPassword("");
    if (!adminFlow) {
      window.location.assign("/book");
      return;
    }
    setStep("check-email");
  }

  async function handleForgot(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    if (await isEmailFrozen(email.trim())) {
      setLoading(false);
      setError(ACCOUNT_FROZEN_MESSAGE);
      return;
    }
    const supabase = createImplicitAuthClient();
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/reset")}`;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      { redirectTo },
    );

    setLoading(false);

    if (resetError) {
      setError(authErrorMessage(resetError.message));
      return;
    }

    setStep("check-email");
  }

  const footerLinks = adminFlow ? (
    <p className="font-body text-xs text-taupe">
      Customer account?{" "}
      <a href="/login?next=/account" className="text-ink underline">
        Customer sign in
      </a>
    </p>
  ) : null;

  if (step === "check-email") {
    const copy =
      mode === "forgot"
        ? "If an account exists for that email, we sent a reset link and a 6-digit code. On a phone, enter the code below."
        : "Check your email to confirm your account. After that, you can sign in with your password.";

    return (
      <div className="mt-10 text-left">
        <p className="font-body text-sm leading-relaxed text-ink">{copy}</p>
        <p className="font-body mt-3 text-xs text-taupe">
          Sent to <span className="font-medium">{email.trim()}</span>.
        </p>
        {mode === "forgot" ? (
          <RecoveryCodeForm
            defaultEmail={email.trim()}
            onVerified={() => {
              window.location.assign("/auth/reset");
            }}
          />
        ) : null}
        <button
          type="button"
          onClick={() => switchMode("signin")}
          className="font-body mt-6 text-xs text-taupe underline"
        >
          Back to sign in
        </button>
      </div>
    );
  }

  const title =
    mode === "signup"
      ? "Create an account"
      : mode === "forgot"
        ? "Reset password"
        : "Sign in";

  const onSubmit =
    mode === "signup"
      ? handleSignUp
      : mode === "forgot"
        ? handleForgot
        : handlePasswordSignIn;

  const submitLabel =
    mode === "signup"
      ? loading
        ? "Creating…"
        : "Create account"
      : mode === "forgot"
        ? loading
          ? "Sending…"
          : "Email reset link"
        : loading
          ? "Signing in…"
          : "Sign in";

  const showPassword = mode === "signin" || mode === "signup";

  return (
    <form onSubmit={onSubmit} className="mt-10 space-y-4 text-left">
      <p className="font-body text-sm font-medium text-ink">{title}</p>
      <div>
        <label htmlFor="login-email" className={bookingLabelClass}>
          Email Address
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={bookingFieldClass}
          placeholder="you@example.com"
        />
      </div>

      {showPassword ? (
        <div>
          <label htmlFor="login-password" className={bookingLabelClass}>
            Password
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            required
            minLength={mode === "signup" ? MIN_PASSWORD_LENGTH : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={bookingFieldClass}
          />
        </div>
      ) : null}

      {mode === "signup" ? (
        <div>
          <label htmlFor="login-confirm-password" className={bookingLabelClass}>
            Confirm Password
          </label>
          <input
            id="login-confirm-password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            className={bookingFieldClass}
          />
        </div>
      ) : null}

      {mode === "signin" ? (
        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              className="h-4 w-4 accent-deep-lavender"
            />
            <span className="font-body text-[10px] font-medium uppercase tracking-[0.16em] text-taupe">
              Remember me
            </span>
          </label>
          <button
            type="button"
            onClick={() => switchMode("forgot")}
            className="font-body text-left text-xs text-ink underline"
          >
            Forgot password?
          </button>
        </div>
      ) : null}

      {error && (
        <p className="font-body text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading || email.trim().length === 0}
        className={bookingPrimaryBtnClass}
      >
        {submitLabel}
      </button>

      <div className="font-body space-y-2 text-xs text-taupe">
        {mode !== "signin" ? (
          <p>
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="text-ink underline"
            >
              Sign in with password
            </button>
          </p>
        ) : null}
        {mode !== "signup" ? (
          <p>
            New here?{" "}
            <button
              type="button"
              onClick={() => switchMode("signup")}
              className="text-ink underline"
            >
              Create an account
            </button>
          </p>
        ) : null}
        {footerLinks}
      </div>
    </form>
  );
}
