'use strict';
// Builds the Android APK without Gradle. Needs (Ubuntu/Debian):
//   apt install openjdk-17-jdk-headless android-sdk-platform-23 aapt zipalign apksigner dalvik-exchange
//   node android/build.js
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const A = __dirname;
const OUT = path.join(ROOT, 'dist', 'android');
const WWW = path.join(OUT, 'assets', 'www');
const JAR = process.env.ANDROID_JAR || '/usr/lib/android-sdk/platforms/android-23/android.jar';
const pkg = require(path.join(ROOT, 'package.json'));
const [maj, min, pat] = pkg.version.split('.').map(Number);
const VERSION_CODE = maj * 10000 + min * 100 + pat;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], ...opts }).toString();

/** Change a desktop sentence for the phone. Fails loudly if the desktop text has changed. */
function swap(text, from, to, file) {
  if (!text.includes(from)) throw new Error(`Android text change no longer matches ${file}: ${from.slice(0, 60)}`);
  return text.split(from).join(to);
}
const CHANGES = {
  'js/app.js': [["'My learning list'", "'Learning'"], ["'AI keys & settings'", "'AI keys'"]],
  'js/settings.js': [
    ['profileCard(), syncCard(), freeCard(), keysCard(), githubCard(), skillscopeCard(), dataCard(), generalCard()', 'profileCard(), syncCard(), freeCard(), keysCard(), githubCard(), dataCard(), generalCard()'],
    ["Keys are encrypted by Windows (' + (data.encryption === 'safe' ? 'DPAPI' : 'basic') + ') and are never shown again.", "Keys are encrypted by the Android Keystore and are never shown again."],
    ["h('button', { class: 'btn', onclick: () => call('openDataFolder') }, 'Open data folder'), ", ''],
  ],
  'js/pages.js': [
    ['Delete this analysis from your history?', 'Remove this job from this phone? A copy already synced to your computer stays there.'],
    ['If SkillScope is installed, its saved numbers are used instantly. Otherwise the app asks GitHub live', 'Skills in the built-in SkillScope history show instantly. For the others the app asks GitHub live'],
    ['Keys are encrypted by Windows and never shown again.', 'Keys are encrypted by the Android Keystore and never shown again.'],
    ['Everything else stays on this computer, and on your own phone if you turn on sync.', 'Everything else stays on this phone, and on your own computer if you turn on sync.'],
    ["h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => call('openDataFolder') }, 'Open data folder'))", 'null'],
    ['Select a word or sentence', 'Press and hold on a word or sentence'],
    ['a teacher window explains it', 'a teacher screen explains it'],
  ],
  'js/drawer.js': [
    ['SkillScope was not found on this computer, so numbers come from', 'Numbers come from'],
  ],
  'index.html': [
    ["connect-src 'none';", "connect-src 'none'; frame-src 'self';"],
    ['<link rel="stylesheet" href="css/app.css">', '<link rel="stylesheet" href="css/app.css">\n<link rel="stylesheet" href="css/android.css">'],
    ['<script src="js/ui.js"></script>', '<script src="js/bridge.js"></script>\n<script src="js/ui.js"></script>'],
    ['<script src="js/app.js"></script>', '<script src="js/touch.js"></script>\n<script src="js/app.js"></script>'],
  ],
  'tutor.html': [
    ['<link rel="stylesheet" href="css/app.css">', '<link rel="stylesheet" href="css/app.css">\n<link rel="stylesheet" href="css/android.css">'],
    ['<script src="js/ui.js"></script>', '<script src="js/embed.js"></script>\n<script src="js/ui.js"></script>'],
  ],
};

function web() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'src', 'renderer'), WWW, { recursive: true });
  for (const [file, list] of Object.entries(CHANGES)) {
    let text = fs.readFileSync(path.join(WWW, file), 'utf8');
    for (const [from, to] of list) text = swap(text, from, to, file);
    fs.writeFileSync(path.join(WWW, file), text);
  }
  // The "Open SkillScope" button in the trend panel has no meaning on a phone
  fs.appendFileSync(path.join(WWW, 'css', 'app.css'), '\n');
  const drawer = path.join(WWW, 'js', 'drawer.js');
  const d = fs.readFileSync(drawer, 'utf8');
  const hidden = d.replace(/h\('button', \{ class: 'btn', onclick: \(\) => call\('skillscopeOpen'\).*?'\\uD83D\\uDCC8 Open SkillScope'\),/, 'null,');
  if (hidden === d) throw new Error('Could not remove the Open SkillScope button');
  fs.writeFileSync(drawer, hidden);
  for (const f of ['touch.js', 'embed.js']) fs.copyFileSync(path.join(A, 'web', f), path.join(WWW, 'js', f));
  fs.copyFileSync(path.join(A, 'web', 'android.css'), path.join(WWW, 'css', 'android.css'));
  const shim = (n) => path.join(A, 'shims', n);
  esbuild.buildSync({
    entryPoints: [path.join(A, 'web', 'bridge.js')], bundle: true, format: 'iife', target: 'chrome90', charset: 'utf8',
    outfile: path.join(WWW, 'js', 'bridge.js'), alias: { fs: shim('fs.js'), path: shim('path.js'), crypto: shim('crypto.js') },
    inject: [path.join(A, 'shims', 'buffer.js')], logLevel: 'warning',
  });
}

function signing() {
  const dir = path.join(A, 'signing');
  const ks = path.join(dir, 'release.keystore'); const pw = path.join(dir, 'password.txt');
  if (!fs.existsSync(ks)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(pw, crypto.randomBytes(18).toString('base64url'));
    const pass = fs.readFileSync(pw, 'utf8').trim();
    run('keytool', ['-genkeypair', '-keystore', ks, '-storetype', 'PKCS12', '-storepass', pass, '-keypass', pass, '-alias', 'ujd', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Upwork Job Decoder']);
  }
  return { ks, pw };
}

function apk() {
  const res = path.join(OUT, 'res');
  fs.cpSync(path.join(A, 'res'), res, { recursive: true });
  for (const [d, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    fs.mkdirSync(path.join(res, 'mipmap-' + d), { recursive: true });
    run('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert("RGBA").resize((int(sys.argv[3]),)*2, Image.LANCZOS).save(sys.argv[2])', path.join(ROOT, 'build', 'icon.png'), path.join(res, 'mipmap-' + d, 'ic_launcher.png'), String(s)]);
  }
  const compiled = path.join(OUT, 'res.zip'); const unaligned = path.join(OUT, 'unaligned.apk'); const gen = path.join(OUT, 'gen');
  run('aapt2', ['compile', '--dir', res, '-o', compiled]);
  run('aapt2', ['link', '-o', unaligned, '-I', JAR, '--manifest', path.join(A, 'AndroidManifest.xml'), '-A', path.join(OUT, 'assets'), '--java', gen,
    '--min-sdk-version', '26', '--target-sdk-version', '34', '--version-code', String(VERSION_CODE), '--version-name', pkg.version, compiled]);
  const classes = path.join(OUT, 'classes'); fs.mkdirSync(classes);
  const src = path.join(A, 'java', 'com', 'jobdecoder', 'upworkjobdecoder');
  run('javac', ['-nowarn', '-source', '8', '-target', '8', '-encoding', 'utf8', '-bootclasspath', JAR, '-d', classes, ...fs.readdirSync(src).map((f) => path.join(src, f))]);
  run('dalvik-exchange', ['--dex', '--min-sdk-version=26', '--output=' + path.join(OUT, 'classes.dex'), classes]);
  run('zip', ['-q', '-j', unaligned, path.join(OUT, 'classes.dex')]);
  const final = path.join(OUT, `UpworkJobDecoder-${pkg.version}.apk`);
  const aligned = path.join(OUT, 'aligned.apk');
  run('zipalign', ['-f', '4', unaligned, aligned]);
  const { ks, pw } = signing();
  run('apksigner', ['sign', '--ks', ks, '--ks-pass', 'file:' + pw, '--out', final, aligned]);
  run('apksigner', ['verify', final]);
  fs.rmSync(final + '.idsig', { force: true });
  return final;
}

web();
if (!process.argv.includes('--web-only')) console.log('APK:', apk());
