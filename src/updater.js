// Cross-platform GitHub Releases updater for FilmBrain (macOS + Windows).
// Works reliably without requiring paid Apple notarization or Windows EV certs.

const fs = require('fs');
const path = require('path');

const DEFAULT_REPO = 'OKAYMIMOT/filmbrain';

function parseSemver(v) {
  const clean = String(v || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return null;
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function selectAssetForPlatform(assets = [], platform = process.platform, arch = process.arch) {
  const list = Array.isArray(assets) ? assets.filter((a) => a && a.name && a.browser_download_url) : [];
  if (!list.length) return null;

  const by = (re) => list.find((a) => re.test(a.name));

  if (platform === 'darwin') {
    if (arch === 'arm64') {
      return (
        by(/arm64.*\.dmg$/i) ||
        by(/universal.*\.dmg$/i) ||
        by(/\.dmg$/i) ||
        by(/arm64.*\.zip$/i) ||
        by(/\.zip$/i) ||
        null
      );
    }
    return (
      by(/(?:x64|intel).*\.dmg$/i) ||
      by(/universal.*\.dmg$/i) ||
      by(/^(?!.*arm64).*\.dmg$/i) ||
      by(/\.dmg$/i) ||
      by(/(?:x64|intel).*\.zip$/i) ||
      by(/\.zip$/i) ||
      null
    );
  }

  if (platform === 'win32') {
    return (
      by(/setup.*\.exe$/i) ||
      by(/\.exe$/i) ||
      null
    );
  }

  return null;
}

async function checkForUpdates({
  currentVersion,
  repo = DEFAULT_REPO,
  platform = process.platform,
  arch = process.arch,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    return { ok: false, error: 'Network fetch is unavailable.' };
  }
  const url = `https://api.github.com/repos/${repo}/releases/latest`;
  try {
    const res = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `FilmBrain/${currentVersion || '0.0.0'}`,
      },
    });
    if (res.status === 404) {
      return {
        ok: true,
        updateAvailable: false,
        currentVersion,
        latestVersion: currentVersion,
        message: 'No published releases yet.',
      };
    }
    if (!res.ok) {
      return { ok: false, error: `GitHub returned HTTP ${res.status}.` };
    }
    const release = await res.json();
    const latestVersion = String(release.tag_name || release.name || '').replace(/^v/i, '').trim();
    const updateAvailable = isNewerVersion(latestVersion, currentVersion);
    const asset = selectAssetForPlatform(release.assets || [], platform, arch);

    return {
      ok: true,
      updateAvailable,
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      releaseUrl: release.html_url || `https://github.com/${repo}/releases/latest`,
      releaseNotes: String(release.body || '').trim().slice(0, 600),
      asset: asset
        ? {
            name: asset.name,
            url: asset.browser_download_url,
            size: Number(asset.size || 0),
          }
        : null,
    };
  } catch (err) {
    return { ok: false, error: `Could not check for updates: ${err.message}` };
  }
}

async function downloadUpdateAsset({
  url,
  fileName,
  destDir,
  onProgress,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!url || !fileName || !destDir) throw new Error('Missing download parameters.');
  const safeName = path.basename(fileName).replace(/[^\w.\-() ]+/g, '_');
  const destPath = path.join(destDir, safeName);

  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'FilmBrain-Updater' },
    redirect: 'follow',
  });
  if (!res || !res.ok) {
    throw new Error(`Download failed (HTTP ${res?.status || 'error'}).`);
  }

  const total = Number(res.headers?.get?.('content-length') || 0);
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const out = fs.createWriteStream(destPath);
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        out.write(chunk);
        received += chunk.length;
        if (typeof onProgress === 'function') {
          onProgress({
            received,
            total,
            percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0,
          });
        }
      }
      await new Promise((resolve, reject) => {
        out.on('finish', resolve);
        out.on('error', reject);
        out.end();
      });
    } catch (err) {
      out.destroy();
      try { fs.unlinkSync(destPath); } catch {}
      throw err;
    }
  } else {
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
    if (typeof onProgress === 'function') {
      onProgress({ received: buf.length, total: buf.length, percent: 100 });
    }
  }

  return destPath;
}

module.exports = {
  DEFAULT_REPO,
  parseSemver,
  isNewerVersion,
  selectAssetForPlatform,
  checkForUpdates,
  downloadUpdateAsset,
};
