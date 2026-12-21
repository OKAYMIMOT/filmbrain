const assert = require('assert');
const { isNewerVersion, selectAssetForPlatform, checkForUpdates } = require('./updater');

(async () => {
  // 1. Semver comparison
  assert.strictEqual(isNewerVersion('0.2.1', '0.2.0'), true);
  assert.strictEqual(isNewerVersion('v1.0.0', '0.9.9'), true);
  assert.strictEqual(isNewerVersion('0.2.0', '0.2.0'), false);
  assert.strictEqual(isNewerVersion('0.1.9', '0.2.0'), false);

  // 2. Platform + arch asset selection
  const assets = [
    { name: 'FilmBrain-0.3.0-arm64.dmg', browser_download_url: 'https://example.com/arm64.dmg', size: 100 },
    { name: 'FilmBrain-0.3.0.dmg', browser_download_url: 'https://example.com/x64.dmg', size: 100 },
    { name: 'FilmBrain Setup 0.3.0.exe', browser_download_url: 'https://example.com/setup.exe', size: 100 },
    { name: 'FilmBrain 0.3.0.exe', browser_download_url: 'https://example.com/portable.exe', size: 100 },
  ];
  assert.strictEqual(selectAssetForPlatform(assets, 'darwin', 'arm64').name, 'FilmBrain-0.3.0-arm64.dmg');
  assert.strictEqual(selectAssetForPlatform(assets, 'darwin', 'x64').name, 'FilmBrain-0.3.0.dmg');
  assert.strictEqual(selectAssetForPlatform(assets, 'win32', 'x64').name, 'FilmBrain Setup 0.3.0.exe');

  // 3. checkForUpdates detects newer release
  const res = await checkForUpdates({
    currentVersion: '0.2.0',
    platform: 'darwin',
    arch: 'arm64',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v0.3.0',
        html_url: 'https://github.com/OKAYMIMOT/filmbrain/releases/tag/v0.3.0',
        body: 'Bug fixes',
        assets,
      }),
    }),
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.updateAvailable, true);
  assert.strictEqual(res.latestVersion, '0.3.0');
  assert.strictEqual(res.asset.name, 'FilmBrain-0.3.0-arm64.dmg');

  console.log('Cross-platform GitHub Releases updater OK');
})();
