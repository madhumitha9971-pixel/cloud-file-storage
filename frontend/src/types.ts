export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: "USER" | "ADMIN";
  quotaBytes: string;
  usedBytes: string;
}

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface FileRecord {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: string;
  scanStatus: string;
  folderId: string | null;
  createdAt: string;
}

export interface AuditRecord {
  id: string;
  action: string;
  targetId: string | null;
  createdAt: string;
}
