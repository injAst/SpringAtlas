export const GITHUB_RELEASES_API =
  "https://api.github.com/repos/injAst/SpringAtlas/releases/latest";

export interface ReleaseAssetInfo {
  id?: number;
  name: string;
  browser_download_url: string;
  size: number;
  updated_at?: string;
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
  hasNewSapx: boolean;
}

const LAST_CHECK_KEY = "springatlas.updater.lastCheckAt";
const LAST_SAPX_SIG_KEY = "springatlas.updater.lastAppliedSapxSig";

export function sapxSignature(asset: ReleaseAssetInfo): string {
  return `${asset.id ?? ""}:${asset.name}:${asset.updated_at ?? asset.size}`;
}

export function isSapxAlreadyApplied(asset: ReleaseAssetInfo | null): boolean {
  if (!asset) return true;
  try {
    return localStorage.getItem(LAST_SAPX_SIG_KEY) === sapxSignature(asset);
  } catch {
    return false;
  }
}

export function markSapxApplied(asset: ReleaseAssetInfo | null): void {
  if (!asset) return;
  try {
    localStorage.setItem(LAST_SAPX_SIG_KEY, sapxSignature(asset));
  } catch {
    // ignore
  }
}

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
    hasNewSapx: Boolean(sapxAsset) && !isSapxAlreadyApplied(sapxAsset),
  };
}

export function shouldAutoCheckUpdate(): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  return true;
}

export function markUpdateChecked(): void {
  try {
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}
