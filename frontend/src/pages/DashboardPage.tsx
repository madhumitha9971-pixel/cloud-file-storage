import React, { useCallback, useEffect, useState } from "react";
import {
  FolderPlus,
  Upload,
  Eye,
  Download,
  Trash2,
  Share2,
  Sun,
  Moon,
  LogOut,
  Search,
  Folder,
  FileText,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { useApp } from "../context/AppContext";
import { AuditRecord, FileRecord, FolderItem } from "../types";
import { PreviewModal, ShareModal } from "../components/Modals";

function formatBytes(bytesStr: string) {
  const n = Number(bytesStr) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function DashboardPage() {
  const { user, setUser, refreshUser, dark, toggleDark, notify } = useApp();
  const [currentFolder, setCurrentFolder] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [logs, setLogs] = useState<AuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [shareTarget, setShareTarget] = useState<FileRecord | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ file: FileRecord; url: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qParam = search.trim() ? `&q=${encodeURIComponent(search.trim())}` : "";
      const fParam = currentFolder ? `parentId=${encodeURIComponent(currentFolder)}` : "parentId=";
      const [listing, activity] = await Promise.all([
        apiFetch<{ folders: FolderItem[]; files: FileRecord[] }>(`/folders?${fParam}${qParam}`),
        apiFetch<{ logs: AuditRecord[] }>("/activity"),
      ]);
      setFolders(listing.folders);
      setFiles(listing.files);
      setLogs(activity.logs);
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }, [currentFolder, search, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!folderName.trim()) return;
    try {
      await apiFetch("/folders", {
        method: "POST",
        body: JSON.stringify({ name: folderName.trim(), parentId: currentFolder }),
      });
      setFolderName("");
      notify("Folder created", "success");
      loadData();
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    try {
      const init = await apiFetch<{ fileId: string; uploadUrl: string }>("/files/upload-url", {
        method: "POST",
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          folderId: currentFolder,
        }),
      });

      const putRes = await fetch(init.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!putRes.ok) throw new Error("Direct S3 upload failed");

      await apiFetch(`/files/${init.fileId}/complete`, { method: "POST" });
      notify(`Uploaded ${file.name}`, "success");
      await Promise.all([loadData(), refreshUser()]);
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setUploading(false);
    }
  }

  async function handleAccess(file: FileRecord, mode: "view" | "download") {
    try {
      const res = await apiFetch<{ url: string }>(`/files/${file.id}/access-url?mode=${mode}`);
      if (mode === "view") {
        setPreviewTarget({ file, url: res.url });
      } else {
        window.open(res.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  async function handleDelete(file: FileRecord) {
    try {
      await apiFetch(`/files/${file.id}`, { method: "DELETE" });
      notify(`Deleted ${file.name}`, "success");
      await Promise.all([loadData(), refreshUser()]);
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
  }

  const quotaPct = user
    ? Math.min(100, Math.round((Number(user.usedBytes) / Math.max(1, Number(user.quotaBytes))) * 100))
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="font-bold text-base sm:text-lg">Cloud File Storage</h1>
          {user && (
            <p className="text-xs text-slate-500">
              {formatBytes(user.usedBytes)} / {formatBytes(user.quotaBytes)} ({quotaPct}%)
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={toggleDark} className="p-2 rounded-lg border dark:border-slate-700" title="Toggle theme">
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button onClick={handleLogout} className="p-2 rounded-lg border dark:border-slate-700" title="Log out">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 space-y-5">
        {/* Quota Bar */}
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-blue-600 transition-all" style={{ width: `${quotaPct}%` }} />
        </div>

        {/* Actions: Search, Upload, New Folder */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="search"
              placeholder="Search files or folders..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg border dark:bg-slate-900 dark:border-slate-800 text-sm"
            />
          </div>
          <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{uploading ? "Uploading..." : "Upload"}</span>
            <input type="file" onChange={handleUpload} disabled={uploading} className="hidden" />
          </label>
          <form onSubmit={handleCreateFolder} className="flex gap-1.5">
            <input
              type="text"
              placeholder="Folder name"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              className="px-3 py-2 rounded-lg border dark:bg-slate-900 dark:border-slate-800 text-sm w-32 sm:w-36"
            />
            <button className="px-3 py-2 rounded-lg border dark:border-slate-700 text-sm inline-flex items-center gap-1">
              <FolderPlus className="w-4 h-4" /> Add
            </button>
          </form>
        </div>

        {currentFolder && (
          <button
            onClick={() => setCurrentFolder(null)}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            ← Back to Root Folder
          </button>
        )}

        {/* Content */}
        {loading ? (
          <p className="text-sm text-slate-500 py-8 text-center">Loading your cloud files...</p>
        ) : folders.length === 0 && files.length === 0 ? (
          <div className="text-center py-10 border border-dashed border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-500">
            No files or folders here yet. Tap <strong>Upload</strong> to add your first file.
          </div>
        ) : (
          <div className="space-y-2">
            {folders.map((fo) => (
              <button
                key={fo.id}
                onClick={() => setCurrentFolder(fo.id)}
                className="w-full flex items-center gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-left hover:border-blue-500"
              >
                <Folder className="w-5 h-5 text-amber-500 shrink-0" />
                <span className="font-medium text-sm truncate">{fo.name}</span>
              </button>
            ))}

            {files.map((fi) => (
              <div
                key={fi.id}
                className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-5 h-5 text-blue-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{fi.name}</p>
                    <p className="text-xs text-slate-500">
                      {formatBytes(fi.sizeBytes)} • {fi.mimeType}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => handleAccess(fi, "view")} className="p-2 rounded hover:bg-slate-100 dark:hover:bg-slate-800" title="Preview">
                    <Eye className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleAccess(fi, "download")} className="p-2 rounded hover:bg-slate-100 dark:hover:bg-slate-800" title="Download">
                    <Download className="w-4 h-4" />
                  </button>
                  <button onClick={() => setShareTarget(fi)} className="p-2 rounded hover:bg-slate-100 dark:hover:bg-slate-800" title="Share">
                    <Share2 className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleDelete(fi)} className="p-2 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40" title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Activity Log */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <h2 className="font-semibold text-sm">Recent Activity</h2>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-500">No activity recorded yet.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {logs.slice(0, 8).map((l) => (
                <li key={l.id} className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span className="font-mono">{l.action}</span>
                  <span className="text-slate-400">{new Date(l.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <PreviewModal
        file={previewTarget?.file ?? null}
        url={previewTarget?.url ?? null}
        onClose={() => setPreviewTarget(null)}
      />
      <ShareModal file={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  );
}
