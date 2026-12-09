export const GITHUB_RELEASES_API =
  "https://api.github.com/repos/injAst/SpringAtlas/releases/latest";

export interface ReleaseAssetInfo {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string | null;
  installerUrl: string | null;
  sapxAsset: ReleaseAssetInfo | null;
}

const LAST_CHECK_KEY = "springatlas.updater.lastCheckAt";

export function parseSemver(raw: string): [number, number, number] {
  const m = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export async function checkGithubRelease(currentVersion: string): Promise<UpdateCheckResult> {
  const resp = await fetch(GITHUB_RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!resp.ok) {
    throw new Error(`GitHub API ответил кодом ${resp.status}`);
  }
  const data = (await resp.json()) as {
    tag_name?: string;
    html_url?: string;
    body?: string;
    published_at?: string;
    assets?: ReleaseAssetInfo[];
  };

  const latestTag = data.tag_name ?? currentVersion;
  const latestVersion = latestTag.replace(/^(release\/|v)/i, "");
  const assets = Array.isArray(data.assets) ? data.assets : [];

  const installer =
    assets.find((a) => a.name.toLowerCase().endsWith(".exe")) ??
    assets.find((a) => a.name.toLowerCase().endsWith(".msi")) ??
    null;

  const sapxAsset = assets.find((a) => a.name.toLowerCase().endsWith(".sapx")) ?? null;

  return {
    currentVersion,
    latestVersion,
    hasUpdate: isNewerVersion(latestVersion, currentVersion),
    releaseUrl: data.html_url ?? "https://github.com/injAst/SpringAtlas/releases",
    releaseNotes: (data.body ?? "").trim(),
    publishedAt: data.published_at ?? null,
    installerUrl: installer?.browser_download_url ?? null,
    sapxAsset,
  };
}

export function shouldAutoCheckUpdate(): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  try {
    const raw = localStorage.getItem(LAST_CHECK_KEY);
    if (!raw) return true;
    const elapsedMs = Date.now() - Number(raw);
    return Number.isNaN(elapsedMs) || elapsedMs > 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function markUpdateChecked(): void {
  try {
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}
