# Android version

The phone app runs the same code as the desktop app (`src/core`, `src/main`, `src/renderer`) inside an Android WebView.

| Part | What it does |
|---|---|
| `java/.../MainActivity.java` | The screen, Back button, clipboard, file saving, Keystore encryption |
| `java/.../NativeHttp.java`, `NativeFiles.java` | Web requests and private storage |
| `web/bridge.js` | Replaces Electron's `main.js` and `preload.js` |
| `web/android.css`, `touch.js`, `embed.js` | Phone layout, press-and-hold to learn, teacher screen |
| `build.js` | Builds and signs the APK (no Gradle) |

## Build

    sudo apt install openjdk-17-jdk-headless android-sdk-platform-23 aapt zipalign apksigner dalvik-exchange python3-pil
    npm install
    npm run android          # APK in dist/android/

## Signing key

`android/signing/` holds the key that signs the APK. It is **not** in git. Keep a private copy:
an update only installs over the old app when it is signed with the same key.
If the folder is missing, `build.js` creates a new key.

## Differences from desktop

- Keys are encrypted by the Android Keystore.
- No link to the SkillScope Windows app; the bundled trend history and live GitHub are used.
- Custom AI endpoints must use https. The only plain-http request allowed is sync with the computer on the home network (`NativeHttp.isHomeSync`); its content is encrypted.
- Keeps 30 days of history once paired with the computer.
- Android 8.0 or newer.
