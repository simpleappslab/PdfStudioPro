// Finishes the native project that `cap add` creates: icons, permissions and opening PDFs from other apps.
// Every change checks its anchor, so a new Capacitor template stops the build instead of being missed.
// Usage: node configure.mjs android|ios
import { cp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [platform] = process.argv.slice(2);
async function edit(file, changes) {
  let text = await readFile(file, 'utf8');
  for (const [before, after] of changes) {
    if (text.split(before).length !== 2) throw Error(file + ' changed: ' + before.trim());
    text = text.replace(before, () => after);
  }
  await writeFile(file, text);
}

if (platform === 'android') {
  const main = 'android/app/src/main/';
  await cp('native/MainActivity.java', main + 'java/com/simpleappslab/pdfstudiopro/MainActivity.java');
  await edit(main + 'AndroidManifest.xml', [
    // Recent files and drafts stay on this phone, so they are kept out of cloud backups too.
    ['android:allowBackup="true"', 'android:allowBackup="false"\n        android:requestLegacyExternalStorage="true"'],
    ['                <category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>\n', `                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" android:mimeType="application/pdf" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
`],
    ['<manifest xmlns:android="http://schemas.android.com/apk/res/android">', '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n    xmlns:tools="http://schemas.android.com/tools">'],
    // A library loads an emoji font from Google Play services at the start. Android then closes the app, with
    // unsaved work, whenever Play services restarts or updates. The app draws its text in the web view, so it
    // never needs that font.
    ['    </application>\n', `        <provider
            android:name="androidx.startup.InitializationProvider"
            android:authorities="\${applicationId}.androidx-startup"
            android:exported="false"
            tools:node="merge">
            <meta-data
                android:name="androidx.emoji2.text.EmojiCompatInitializer"
                tools:node="remove" />
        </provider>
    </application>
`],
    ['    <uses-permission android:name="android.permission.INTERNET" />\n', `    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <!-- Only older phones need this to save into Documents. -->
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
`],
  ]);
  await edit(main + 'res/values/styles.xml', [
    ['        <item name="android:background">@drawable/splash</item>\n', `        <item name="windowSplashScreenBackground">@color/brand</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/splash</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
`],
  ]);
  for (const name of await readdir(main + 'res')) {
    if (/^drawable-(?:land|port)-/.test(name)) await rm(path.join(main, 'res', name), { recursive: true });
  }
  await writeFile(main + 'res/values/ic_launcher_background.xml',
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#4F3CD0</color>\n    <color name="brand">#4F3CD0</color>\n</resources>\n');
  await cp('resources/android', main + 'res', { recursive: true });
  const [major, minor, patch] = JSON.parse(await readFile('package.json', 'utf8')).version.split('.').map(Number);
  const build = Number(process.env.GITHUB_RUN_NUMBER || 1);
  await edit('android/app/build.gradle', [
    ['versionCode 1\n', 'versionCode ' + build + '\n'],
    ['versionName "1.0"', `versionName "${major}.${minor}.${patch}"`],
  ]);
} else if (platform === 'ios') {
  const main = 'ios/App/App/';
  await cp('native/SceneDelegate.swift', main + 'SceneDelegate.swift');
  await edit(main + 'Info.plist', [
    ['\t<key>LSRequiresIPhoneOS</key>\n', `	<key>NSCameraUsageDescription</key>
	<string>PDF Studio Pro uses the camera to scan documents into PDFs. Photos stay on your device.</string>
	<key>NSPhotoLibraryAddUsageDescription</key>
	<string>Lets you save a page picture to your photos when you share it.</string>
	<key>UIFileSharingEnabled</key>
	<true/>
	<key>LSSupportsOpeningDocumentsInPlace</key>
	<true/>
	<key>CFBundleDocumentTypes</key>
	<array>
		<dict>
			<key>CFBundleTypeName</key>
			<string>PDF document</string>
			<key>CFBundleTypeRole</key>
			<string>Editor</string>
			<key>LSHandlerRank</key>
			<string>Alternate</string>
			<key>LSItemContentTypes</key>
			<array>
				<string>com.adobe.pdf</string>
			</array>
		</dict>
	</array>
	<key>LSRequiresIPhoneOS</key>
`],
  ]);
  await cp('resources/ios', main + 'Assets.xcassets', { recursive: true });
} else throw Error('Usage: node configure.mjs android|ios');
