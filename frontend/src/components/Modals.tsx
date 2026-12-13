import React, { useState } from "react";
import { X, Link2, Share2, Copy } from "lucide-react";
import { apiFetch } from "../api/client";
import { FileRecord } from "../types";
import { useApp } from "../context/AppContext";

export function PreviewModal({
  file,
  url,
  onClose,
}: {
  file: FileRecord | null;
  url: string | null;
  onClose: () => void;
}) {
  if (!file || !url) return null;
  const isImage = file.mimeType.startsWith("image/");
  const isPdf = file.mimeType === "application/pdf";

  return (
    <div className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-3">
      <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-2xl p-4 shadow-xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold truncate pr-2 text-slate-900 dark:text-white">{file.name}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-100 dark:bg-slate-950 rounded-lg p-2">
          {isImage ? (
            <img src={url} alt={file.name} className="max-h-[65vh] object-contain rounded" />
          ) : isPdf ? (
            <iframe src={url} title={file.name} className="w-full h-[65vh] rounded" />
          ) : (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm"
            >
              Open File in New Tab
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export function ShareModal({ file, onClose }: { file: FileRecord | null; onClose: () => void }) {
  const { notify } = useApp();
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState<"VIEW" | "DOWNLOAD">("VIEW");
  const [hours, setHours] = useState(24);
  const [password, setPassword] = useState("");
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!file) return null;

  async function handleUserShare(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/files/${file!.id}/shares`, {
        method: "POST",
        body: JSON.stringify({ email, permission }),
      });
      notify(`Shared with ${email}`, "success");
      setEmail("");
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string }>(`/files/${file!.id}/links`, {
        method: "POST",
        body: JSON.stringify({
          permission,
          expiresInHours: Number(hours),
          password: password.trim() || undefined,
        }),
      });
      const shareUrl = `${window.location.origin}/share/${res.token}`;
      setGeneratedLink(shareUrl);
      notify("Expiring share link created", "success");
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-3">
      <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-md p-4 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold truncate text-slate-900 dark:text-white">Share "{file.name}"</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleUserShare} className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <label className="text-xs font-medium flex items-center gap-1 text-slate-600 dark:text-slate-300">
            <Share2 className="w-3.5 h-3.5" /> Share with user by email
          </label>
          <div className="flex gap-2">
            <input
              type="email"
              required
              placeholder="colleague@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded border dark:bg-slate-800 dark:border-slate-700 text-sm"
            />
            <select
              value={permission}
              onChange={(e) => setPermission(e.target.value as "VIEW" | "DOWNLOAD")}
              className="px-2 py-1.5 rounded border dark:bg-slate-800 dark:border-slate-700 text-sm"
            >
              <option value="VIEW">View</option>
              <option value="DOWNLOAD">Download</option>
            </select>
            <button
              disabled={busy}
              className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-50"
            >
              Add
            </button>
          </div>
        </form>

        <form onSubmit={handleCreateLink} className="space-y-2">
          <label className="text-xs font-medium flex items-center gap-1 text-slate-600 dark:text-slate-300">
            <Link2 className="w-3.5 h-3.5" /> Create expiring link
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={1}
              max={720}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="px-3 py-1.5 rounded border dark:bg-slate-800 dark:border-slate-700 text-sm"
              placeholder="Hours"
            />
            <input
              type="password"
              placeholder="Optional password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="px-3 py-1.5 rounded border dark:bg-slate-800 dark:border-slate-700 text-sm"
            />
          </div>
          <button
            disabled={busy}
            className="w-full py-2 rounded bg-emerald-600 text-white text-sm font-medium disabled:opacity-50"
          >
            Generate Link
          </button>
          {generatedLink && (
            <div className="flex items-center gap-2 p-2 rounded bg-slate-100 dark:bg-slate-800 text-xs break-all">
              <span className="flex-1">{generatedLink}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(generatedLink);
                  notify("Link copied", "success");
                }}
                className="p-1.5 rounded bg-slate-200 dark:bg-slate-700"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
