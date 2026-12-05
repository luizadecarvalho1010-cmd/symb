"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";

export function LoginForm({ initialError }: { initialError?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, {
    status: initialError ? "error" : "idle",
    message: initialError,
  });

  if (state.status === "sent") {
    return (
      <div className="space-y-2 text-center" role="status">
        <p className="font-serif text-xl">Confira seu e-mail.</p>
        <p className="text-sm text-muted">
          Se <span className="text-ink-soft">{state.message}</span> puder entrar, um link de acesso chegará em instantes.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3">
      <label htmlFor="email" className="sr-only">
        E-mail
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        autoFocus
        placeholder="seu@email.com"
        className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-[15px] outline-none transition placeholder:text-muted focus:border-accent"
      />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-ink px-4 py-3 text-[15px] font-medium text-paper transition hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Enviando…" : "Receber link de acesso"}
      </button>
      {state.status === "error" && (
        <p className="text-center text-sm text-danger" role="alert">
          {state.message}
        </p>
      )}
    </form>
  );
}
