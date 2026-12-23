export const formatSize = (bytes: number) => {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
};

export const formatSpeed = (bytes: number) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB/s` : `${Math.round(bytes / 1e3)} KB/s`;

export const formatDuration = (seconds: number) => {
  const s = Math.round(seconds);
  const [h, m, rest] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(rest)}` : `${m}:${pad(rest)}`;
};

export const formatEta = (seconds: number) => {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec left`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min left`;
  return `${(seconds / 3600).toFixed(1)} hr left`;
};

export const errorText = (error: unknown) =>
  typeof error === "string" ? error : error instanceof Error ? error.message : "Something went wrong. Try again.";

export const parseLink = (text: string): URL | null => {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  // Accept links copied without their https://
  const full = /^https?:\/\//i.test(trimmed) ? trimmed : /^([\w-]+\.)+[a-z]{2,}\//i.test(trimmed) ? `https://${trimmed}` : "";
  try {
    return full ? new URL(full) : null;
  } catch {
    return null;
  }
};
