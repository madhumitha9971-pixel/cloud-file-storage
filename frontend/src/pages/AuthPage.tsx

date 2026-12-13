import React, { useState } from "react";
import { apiFetch } from "../api/client";
import { useApp } from "../context/AppContext";
import { UserProfile } from "../types";

export function AuthPage() {
  const { setUser, notify } = useApp();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "register") {
        await apiFetch("/auth/register", {
          method: "POST",
          body: JSON.stringify({ name, email, password }),
        });
        notify("Registered! Signing you in...", "success");
      }
      const profile = await apiFetch<UserProfile>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setUser(profile);
      notify(`Welcome, ${profile.name}`, "success");
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm"
      >
        <h1 className="text-xl font-bold">{mode === "login" ? "Cloud Vault Login" : "Create Account"}</h1>
        {mode === "register" && (
          <input
            type="text"
            required
            placeholder="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border dark:bg-slate-800 dark:border-slate-700 text-sm"
          />
        )}
        <input
          type="email"
          required
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border dark:bg-slate-800 dark:border-slate-700 text-sm"
        />
        <input
          type="password"
          required
          minLength={8}
          placeholder="Password (min 8 chars)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border dark:bg-slate-800 dark:border-slate-700 text-sm"
        />
        <button
          disabled={submitting}
          className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm disabled:opacity-50"
        >
          {submitting ? "Please wait..." : mode === "login" ? "Log In" : "Sign Up"}
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === "login" ? "register" : "login")}
          className="w-full text-xs text-blue-600 dark:text-blue-400 hover:underline"
        >
          {mode === "login" ? "Need an account? Register" : "Already have an account? Log in"}
        </button>
      </form>
    </div>
  );
}
