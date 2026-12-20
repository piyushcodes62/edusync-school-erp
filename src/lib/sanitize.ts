const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtube-nocookie.com",
]);

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeText(input: string): string {
  let cleaned = input;
  // Remove script and style blocks completely including inner content
  cleaned = cleaned.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  cleaned = cleaned.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  // Remove inline event handlers (e.g., onclick="...", onload=...)
  cleaned = cleaned.replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Remove dangerous URI schemes
  cleaned = cleaned.replace(/\b(?:javascript|vbscript|data)\s*:/gi, "");
  // Strip any remaining HTML tags
  cleaned = cleaned.replace(/<[^>]*>/g, "");
  // Escape any stray angle brackets
  cleaned = cleaned.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return cleaned.trim();
}

export class InvalidVideoUrlError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "InvalidVideoUrlError";
  }
}

export function validateVideoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidVideoUrlError("Invalid video URL");
  }

  if (parsed.protocol !== "https:") {
    throw new InvalidVideoUrlError("Video URL must use https://");
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    throw new InvalidVideoUrlError(
      "Only youtube.com and youtu.be video URLs are allowed"
    );
  }

  let videoId: string | null = null;
  const pathParts = parsed.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    videoId = pathParts[0] ?? null;
  } else {
    const vParam = parsed.searchParams.get("v");
    if (vParam) {
      videoId = vParam;
    } else if (
      pathParts.length >= 2 &&
      (pathParts[0] === "embed" ||
        pathParts[0] === "shorts" ||
        pathParts[0] === "live")
    ) {
      videoId = pathParts[1] ?? null;
    }
  }

  if (!videoId || !YOUTUBE_ID_REGEX.test(videoId)) {
    throw new InvalidVideoUrlError("Could not extract a valid YouTube video ID");
  }

  return `https://www.youtube.com/embed/${videoId}`;
}
