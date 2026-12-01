#!/usr/bin/env node
/**
 * Writes public/downloads/version.json (+ optional desktop latest.yml stubs).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatUpdatedLabel, packageVersion, readBuildInfo } from './build-info-utils.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const downloads = join(root, 'public', 'downloads');
const base = process.env.SCORR_PUBLIC_URL || 'https://scorr.walfia.ai';

function sha512File(path) {
  if (!existsSync(path)) return null;
  const buf = readFileSync(path);
  return createHash('sha512').update(buf).digest('base64');
}

function androidGradleVersion() {
  try {
    const gradle = readFileSync(join(root, 'android/app/build.gradle'), 'utf8');
    const code = gradle.match(/versionCode\s+(\d+)/);
    const name = gradle.match(/versionName\s+"([^"]+)"/);
    return {
      versionCode: code ? Number(code[1]) : 12,
      versionName: name ? name[1] : '',
    };
  } catch {
    return { versionCode: 12, versionName: '' };
  }
}

// Desktop feed URLs are pinned here. Never read them from .env / .env.local /
// .env.desktop-urls — those files still point Windows at desktop-v1.3.8.
// desktop-v1.3.46 crashes on start. 1.3.46 and 1.3.47 stay pre-releases.
// Windows and Linux installers are both desktop 1.3.55.
// The website Windows feed is WINDOWS_RELEASE.
const WINDOWS_RELEASE = '1.3.55';
const LINUX_RELEASE = '1.3.55';
const WINDOWS_INSTALLERS = {
  '1.3.45': {
    sha512: '6xOC8K5GcOgSmr4RXEQ2P+VgRyTARv6NCVlQ8/glrm294xhrdedgepTw9uTrLLbAj7C77Xr3FK7/goujBkY30Q==',
    size: 92397531,
    releaseDate: '2026-10-19T20:02:31.650Z',
  },
  '1.3.48': {
    sha512: '8NwKpqnj5JefgwFKvkLSlRTPwHbuHTuEXOXGRJzAEiGVdyRk3jlO1VOa/KIXat1/jVHYhnWXjugZOMb3g3RU4A==',
    size: 92385285,
    releaseDate: '2026-10-21T16:49:33.787Z',
  },
  '1.3.49': {
    sha512: '3T5zizzyD/bGA66COztqoIsS7/W/qbcLPjWfPTIqT8h/cPbRM7AkulPONw3mspUd0jRA2gcV3T6N2hkC6NxWgQ==',
    size: 92386022,
    releaseDate: '2026-10-21T20:45:46.128Z',
  },
  '1.3.50': {
    sha512: 'Zl324XykG/oq9O9hM/LF9NjzsGkroBTxcGhac4GvFx9EsMcrcQt/yMiZA7eQYa/zf5YfpO7gfDpni8nd0QXSAQ==',
    size: 92387283,
    releaseDate: '2026-10-22T13:38:00.000Z',
  },
  '1.3.51': {
    sha512: '4N4j9QF32cZOgMzmz/hfbDOq9rlE1UzWRjUjqTpf5Fg8th1NpuvNl6e6pkrkjn+bBfH9Zebn1Sk8V80baOswvw==',
    size: 92388483,
    releaseDate: '2026-10-22T14:15:44.187Z',
  },
  '1.3.52': {
    sha512: '7yuYqg4akQyKiT9TWFiqcFx7fFZrTZzsiheoxC9/iXgrzTmJmZ8FlOdTiLq5KMBxsbP+MMSvz+mpGETJkkCsRA==',
    size: 92388163,
    releaseDate: '2026-11-06T20:50:00.000Z',
  },
  '1.3.53': {
    sha512: 'zH0zCrFSJ/EXpx+NUqv5+DMI9QFj7SgBClSGY572YdrvnAuCMOZcCZjK0fpuziQnfBWcBDM1VoK6ezc7ljAhEA==',
    size: 92388869,
    releaseDate: '2026-11-06T21:50:00.000Z',
  },
  '1.3.55': {
    sha512: '1VDZWSRmky6WIpnlMMzcG7gsCbfupKmfHu+CKHVBjWSAWQ0BgrDgJjCoMIobiAEWMCRB8cBKleDnQnJbw3Ifiw==',
    size: 92390135,
    releaseDate: '2026-12-01T14:44:51.958Z',
  },
};
const winInstaller = WINDOWS_INSTALLERS[WINDOWS_RELEASE];
if (!winInstaller) {
  console.error(`Windows feed check failed: no installer metadata for ${WINDOWS_RELEASE}`);
  process.exit(1);
}
const GH_RELEASE = 'https://github.com/usmanHassanzai/HR/releases/download';
const winUrl = `${GH_RELEASE}/desktop-v${WINDOWS_RELEASE}/Scorr-Setup.exe`;
const debUrl = `${GH_RELEASE}/desktop-v${LINUX_RELEASE}/Scorr.deb`;
const appImageUrl = `${GH_RELEASE}/desktop-v${LINUX_RELEASE}/Scorr.AppImage`;

function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => Number(n) || 0);
  const pb = String(b).split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

function versionFromDesktopUrl(url) {
  const m = String(url || '').match(/desktop-v(\d+(?:\.\d+){1,2})/);
  return m ? m[1] : '';
}

function lastPublishedWindowsRelease() {
  // GitHub Latest. Do not call gh: Vercel builds have no GitHub CLI, and a
  // pre-release (1.3.46, 1.3.47, 1.3.48) must not make the 1.3.45 feed fail.
  return '1.3.45';
}

function failWindowsFeed(message) {
  console.error(`Windows feed check failed: ${message}`);
  process.exit(1);
}

function assertWindowsFeed(url, feedVersion) {
  const fromUrl = versionFromDesktopUrl(url);
  const floor = lastPublishedWindowsRelease();
  if (!fromUrl) {
    failWindowsFeed(`Windows URL has no desktop-v version: ${url}`);
  }
  if (compareVersions(fromUrl, floor) < 0 || compareVersions(feedVersion, floor) < 0) {
    failWindowsFeed(
      `Windows feed ${feedVersion} (${url}) is older than the last published release ${floor}`,
    );
  }
}

const version = packageVersion(root);
const buildInfo = readBuildInfo(root);

function readViteWebBuildId() {
  // dist/.web-build-id is written in Vite writeBundle with the exact define id.
  for (const rel of ['dist/.web-build-id', 'public/.web-build-id']) {
    const p = join(root, rel);
    if (!existsSync(p)) continue;
    const v = readFileSync(p, 'utf8').trim();
    if (v) return v;
  }
  return '';
}

// Prefer the id Vite already baked into the JS bundle (see vite.config.ts).
// Do not prefer a stale process.env.VITE_WEB_BUILD_ID over the file Vite just wrote.
const webBuildId =
  readViteWebBuildId() ||
  process.env.VITE_WEB_BUILD_ID ||
  `${version}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}`;

const notes =
  process.env.SCORR_RELEASE_NOTES ||
  'Scorr 1.3.55 includes the current site: login email changes, company holidays and leave, shift assignment, subscription plans, and sign-out that stays signed out. Linux checks in when you sign in to the computer. If an Android install fails with a signature error, uninstall the old debug APK once, then install this release.';

const apkPath = join(downloads, 'scorr.apk');
const appImagePath = join(downloads, 'Scorr.AppImage');

let previousManifest = null;
try {
  previousManifest = JSON.parse(readFileSync(join(downloads, 'version.json'), 'utf8'));
} catch {
  previousManifest = null;
}

const gradleAndroid = androidGradleVersion();
const previousAndroid = previousManifest?.android;
const previousAndroidCode = Number(previousAndroid?.versionCode) || 0;
// Keep a published APK version until gradle moves ahead, then publish that build.
const android =
  previousAndroid?.versionName && previousAndroidCode >= gradleAndroid.versionCode
    ? previousAndroid
    : {
        versionName: gradleAndroid.versionName || version,
        versionCode: gradleAndroid.versionCode,
        apkUrl: `${base}/downloads/scorr.apk`,
        notes,
        minSupportedCode: Number(process.env.SCORR_ANDROID_MIN_CODE || previousAndroid?.minSupportedCode || 1),
        sizeBytes: existsSync(apkPath) ? statSync(apkPath).size : buildInfo.android?.sizeBytes || null,
      };

const manifest = {
  generatedAt: new Date().toISOString(),
  webBuildId,
  mandatory: process.env.SCORR_UPDATE_MANDATORY === '1',
  notes,
  android,
  windows: {
    version: WINDOWS_RELEASE,
    setupUrl: winUrl,
    latestYmlUrl: `${base}/downloads/desktop/latest.yml`,
    notes,
  },
  linux: {
    version: LINUX_RELEASE,
    debUrl,
    appImageUrl,
    latestYmlUrl: `${base}/downloads/desktop/latest-linux.yml`,
    notes,
  },
  ios: previousManifest?.ios?.version
    ? previousManifest.ios
    : {
    version,
    pwaUrl: `${base}/?app=1`,
    storeUrl: process.env.SCORR_IOS_STORE_URL || null,
    notes: 'Home Screen / PWA updates with the website. Native IPA uses TestFlight or the App Store when published.',
  },
};

mkdirSync(downloads, { recursive: true });
const versionJson = `${JSON.stringify(manifest, null, 2)}\n`;
writeFileSync(join(downloads, 'version.json'), versionJson);

const desktopDir = join(downloads, 'desktop');
mkdirSync(desktopDir, { recursive: true });

let latestYml = '';
let latestLinuxYml = '';

// Installer hash and size come from WINDOWS_INSTALLERS for WINDOWS_RELEASE.
// Do not hash a different local exe, and do not read the URL from .env.
latestYml = [
  `version: ${WINDOWS_RELEASE}`,
  'files:',
  `  - url: ${winUrl}`,
  `    sha512: ${winInstaller.sha512}`,
  `    size: ${winInstaller.size}`,
  `path: ${winUrl}`,
  `sha512: ${winInstaller.sha512}`,
  `releaseDate: '${winInstaller.releaseDate}'`,
  '',
].join('\n');
writeFileSync(join(desktopDir, 'latest.yml'), latestYml);

if (existsSync(appImagePath) && appImageUrl) {
  const size = statSync(appImagePath).size;
  const sha = sha512File(appImagePath);
  latestLinuxYml = [
    `version: ${LINUX_RELEASE}`,
    `files:`,
    `  - url: ${appImageUrl}`,
    `    sha512: ${sha}`,
    `    size: ${size}`,
    `path: ${appImageUrl}`,
    `sha512: ${sha}`,
    `releaseDate: ${new Date().toISOString()}`,
    '',
  ].join('\n');
  writeFileSync(join(desktopDir, 'latest-linux.yml'), latestLinuxYml);
}

assertWindowsFeed(manifest.windows.setupUrl, manifest.windows.version);
assertWindowsFeed(winUrl, versionFromDesktopUrl(latestYml) || WINDOWS_RELEASE);

const meta = {
  webBuildId,
  version,
  generatedAt: manifest.generatedAt,
  updatedLabel: formatUpdatedLabel(),
};
const metaJson = `${JSON.stringify(meta, null, 2)}\n`;
writeFileSync(join(root, 'public', 'build-meta.json'), metaJson);

// Vercel deploys dist/ — vite copies public/ before write-version-json runs, so
// we must mirror manifests into dist or production stays on a stale webBuildId.
const distDownloads = join(root, 'dist', 'downloads');
const distDesktop = join(distDownloads, 'desktop');
mkdirSync(distDesktop, { recursive: true });
try {
  writeFileSync(join(root, 'dist', 'build-meta.json'), metaJson);
  writeFileSync(join(distDownloads, 'version.json'), versionJson);
  if (latestYml) writeFileSync(join(distDesktop, 'latest.yml'), latestYml);
  if (latestLinuxYml) writeFileSync(join(distDesktop, 'latest-linux.yml'), latestLinuxYml);
} catch (e) {
  console.warn('Could not mirror manifests into dist/', e?.message || e);
}

function syncWindowsPointers() {
  const vercelPath = join(root, 'vercel.json');
  let vercel;
  try {
    vercel = JSON.parse(readFileSync(vercelPath, 'utf8'));
  } catch (e) {
    failWindowsFeed(`vercel.json could not be read: ${e?.message || e}`);
  }
  if (!Array.isArray(vercel.redirects)) vercel.redirects = [];
  let winRedirect = vercel.redirects.find((entry) => entry?.source === '/downloads/Scorr-Setup.exe');
  if (!winRedirect) {
    winRedirect = { source: '/downloads/Scorr-Setup.exe', destination: winUrl, permanent: false };
    vercel.redirects.unshift(winRedirect);
  }
  const destinationChanged = winRedirect.destination !== winUrl;
  winRedirect.destination = winUrl;
  const vercelNext = `${JSON.stringify(vercel, null, 2)}\n`;
  if (destinationChanged) writeFileSync(vercelPath, vercelNext);

  const info = readBuildInfo(root);
  info.desktop = info.desktop || {};
  info.desktop.version = WINDOWS_RELEASE;
  info.desktop.releaseTag = `desktop-v${WINDOWS_RELEASE}`;
  info.desktop.updatedAt = winInstaller.releaseDate;
  info.desktop.updatedLabel = formatUpdatedLabel(new Date(winInstaller.releaseDate));
  info.desktop.platforms = info.desktop.platforms || {};
  const winBytes = winInstaller.size;
  info.desktop.platforms.windows = {
    ...(info.desktop.platforms.windows || {}),
    available: true,
    filename: 'Scorr-Setup.exe',
    sizeBytes: winBytes,
    sizeLabel: `${(winBytes / (1024 * 1024)).toFixed(1)} MB`,
    url: winUrl,
  };
  const infoJson = `${JSON.stringify(info, null, 2)}\n`;
  writeFileSync(join(downloads, 'build-info.json'), infoJson);

  const distDir = join(root, 'dist');
  if (!existsSync(distDir)) return;
  mkdirSync(join(distDir, 'downloads'), { recursive: true });
  writeFileSync(join(distDir, 'vercel.json'), vercelNext.endsWith('\n') ? vercelNext : `${vercelNext}\n`);
  writeFileSync(join(distDir, 'downloads', 'build-info.json'), infoJson);
}

function assertBuiltFilesOmitOldWindows() {
  const banned = ['desktop-v1.3.46', 'desktop-v1.3.47'];
  const distDir = join(root, 'dist');
  if (!existsSync(distDir)) {
    failWindowsFeed('dist/ is missing, so the Windows URL check cannot run');
  }
  const hits = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      const text = readFileSync(path).toString('utf8');
      for (const token of banned) {
        if (text.includes(token)) hits.push(`${path} contains ${token}`);
      }
    }
  };
  walk(distDir);
  if (hits.length) {
    failWindowsFeed(`built files still point at an old Windows release:\n${hits.join('\n')}`);
  }
}

syncWindowsPointers();
assertBuiltFilesOmitOldWindows();

console.log('Wrote downloads/version.json + build-meta.json', {
  version,
  webBuildId,
  winUrl,
  windowsVersion: manifest.windows.version,
  appImageUrl,
});
