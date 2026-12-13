import React, { useState } from "react";
import { useParams } from "react-router-dom";
import { apiFetch } from "../api/client";

export function SharedLinkPage() {
  const { token } = useParams();
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ url: string; name: string }>(`/public/links/${token}/access`, {
        method: "POST",
        body: JSON.stringify({ password: password || undefined }),
      });
      setResult(res);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <h1 className="font-bold text-lg">Shared File Link</h1>
        {!result ? (
          <form onSubmit={unlock} className="space-y-3">
            <input
              type="password"
              placeholder="Password (if required)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border dark:bg-slate-800 dark:border-slate-700 text-sm"
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <button className="w-full py-2 rounded-lg bg-blue-600 text-white text-sm font-medium">
              Access File
            </button>
          </form>
        ) : (
          <a
            href={result.url}
            target="_blank"
            rel="noreferrer"
            className="block text-center py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium"
          >
            Open {result.name}
          </a>
        )}
      </div>
    </div>
  );
}
