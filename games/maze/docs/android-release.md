# Android-Release (Google Play)

Stand: Vorbereitung ohne Android-SDK gebaut (siehe Abschnitt "Nicht verifiziert"). Alle Befehle laufen im Repo-Wurzelverzeichnis, sofern nicht anders angegeben.

## Eckdaten

| Punkt | Wert |
|---|---|
| Technik | Capacitor 8.5.3 (Android), Web-Build in `dist/`, lokal im WebView ausgeliefert (`https://localhost`) |
| appId / Package | `de.irrgartenwacht.game` (Konstante `APP_ID` in `capacitor.config.ts`, zusaetzlich in `android/app/build.gradle`, `strings.xml`, `MainActivity.java`) |
| SDK | minSdk 24, compileSdk/targetSdk 36 (`android/variables.gradle`) |
| Toolchain | AGP 8.13.0, Gradle 8.14.3 (Wrapper), JDK 21 (mind. 17) |
| Berechtigungen | nur `INTERNET` |
| Ausrichtung | Hochformat fest, Immersive-Vollbild (Leisten per Wischen) |
| Release-Format | AAB (`bundleRelease`) |

**Achtung: Die appId ist nach der ersten Veroeffentlichung PERMANENT.** Sie ist der Paketname in Google Play und laesst sich nie aendern. Vor dem Anlegen der App in der Play Console endgueltig festlegen. Aenderung vorher: `capacitor.config.ts` (`APP_ID`), `applicationId` und `namespace` in `android/app/build.gradle`, `android/app/src/main/res/values/strings.xml`, Paketordner und `package` in `MainActivity.java` (Pfad `android/app/src/main/java/...`), danach `npx cap sync android`.

## Voraussetzungen (einmalig, lokal)

- Android Studio (aktuelle Version) mit SDK Platform 36 und Build-Tools 36.x, oder nur das Command-line-SDK.
- JDK 21. `ANDROID_HOME` setzen bzw. `android/local.properties` mit `sdk.dir=/pfad/zum/Android/Sdk` anlegen (Datei ist git-ignoriert).
- Node 22, `npm ci`.

## Version erhoehen

- `versionName` kommt aus `package.json` (`version`).
- `versionCode` steht in `android/version.properties`. Er muss bei **jedem** Play-Upload hoeher sein als beim vorherigen. Von Hand hochzaehlen.

```bash
# Beispiel: versionCode von 1 auf 2
sed -i 's/^versionCode=.*/versionCode=2/' android/version.properties
```

## Upload-Keystore erzeugen (einmalig) und sichern

Der Keystore wird nie committet (`*.jks`, `*.keystore` und `android/keystore.properties` stehen in `.gitignore`). Ablage ausserhalb des Repos.

```bash
mkdir -p ~/secure && keytool -genkeypair -v \
  -keystore ~/secure/irrgarten-upload.jks \
  -alias irrgarten-upload -keyalg RSA -keysize 4096 -validity 10000
```

Passwoerter und Zertifikatsangaben (Name, Ort) interaktiv eingeben und im Passwortmanager ablegen.

**Sicherung:** Die `.jks`-Datei und beide Passwoerter an mindestens zwei getrennten Orten sichern (Passwortmanager plus verschluesseltes Backup/USB-Stick).

**Keystore-Verlust:** Mit Play App Signing (unten) ist der Upload-Key ersetzbar (Zuruecksetzen ueber den Play-Support). Ohne Play App Signing waeren Updates der App unmoeglich. Deshalb Play App Signing nicht abwaehlen.

## Signierung konfigurieren

Variante A: Datei `android/keystore.properties` (git-ignoriert).

```bash
cp android/keystore.properties.example android/keystore.properties
# danach storeFile, storePassword, keyAlias, keyPassword eintragen
```

Variante B: Umgebungsvariablen (haben Vorrang), z. B. fuer CI:

```bash
export IRRGARTEN_KEYSTORE=~/secure/irrgarten-upload.jks
export IRRGARTEN_KEYSTORE_PASSWORD='...'
export IRRGARTEN_KEY_ALIAS=irrgarten-upload
export IRRGARTEN_KEY_PASSWORD='...'
```

Ist nichts gesetzt, baut `bundleRelease` ein **unsigniertes** AAB (fuer Play nicht hochladbar).

## Play App Signing

Beim ersten Upload in der Play Console "Play App Signing" aktivieren (Standard). Google haelt den App-Signing-Key, der eigene Keystore ist nur der Upload-Key. Das AAB wird mit dem Upload-Key signiert, Google signiert die ausgelieferten APKs neu.

## Release-AAB bauen

```bash
npm ci
npm run build:app && npx cap sync android && cd android && ./gradlew bundleRelease
```

Ergebnis: `android/app/build/outputs/bundle/release/app-release.aab`. Dieses AAB in der Play Console hochladen (Bezahl-App, Einmalkauf, keine In-App-Produkte, keine Werbung).

Kurzform fuer Web plus Sync: `npm run cap:sync`.

## Test auf echtem Geraet

USB-Debugging am Handy aktivieren, Geraet verbinden (`adb devices` muss es zeigen).

```bash
npm run build:app && npx cap sync android && cd android && ./gradlew installDebug
# alternativ APK bauen und per adb installieren:
./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Oder in Android Studio: `npx cap open android`, Geraet waehlen, Run.

Pruefen: Start im Hochformat, kein Service Worker, Einzelspieler, Zurueck-Taste (Spiel -> Menue, Menue -> App schliessen), Mehrspieler ueber zwei Geraete in verschiedenen Netzen (WebRTC/Nostr, siehe Einschraenkungen in `handover.md`).

## Web-Build fuer die App

`npm run build:app` = `tsc --noEmit && vite build --mode app`. Unterschiede zum Pages-Build (`npm run build`): relative Basis `./`, kein Service Worker (`virtual:pwa-register` wird durch `src/app/pwa-stub.ts` ersetzt), Zurueck-Taste ueber `@capacitor/app` (`src/app/native.ts`, nur im App-Modus geladen). Der Pages-Build bleibt unveraendert.

## Icon und Splash

Quelle ist `public/icons/icon-512.png` (PNGs sind per `.gitignore` nicht im Repo; ggf. zuerst `node scripts/make-icons.mjs`). Neu erzeugen:

```bash
node scripts/make-icons.mjs && npm run android:assets
```

Das Skript (`scripts/make-android-assets.mjs`, ohne Abhaengigkeiten) schreibt adaptive Icons (Hintergrund `#241810`, Turm in der 66-dp-Sicherheitszone), Legacy-Icons und die Splash-Bilder. Die erzeugten PNGs unter `android/` sind im Repo versioniert.

## WebRTC im WebView

Trystero nutzt `RTCPeerConnection` und WebSockets (Nostr-Relays). Beides arbeitet im Android-System-WebView (Chromium) ohne zusaetzliche Berechtigung; Daten-Channels brauchen weder Kamera noch Mikrofon. `INTERNET` reicht. Auf dem Geraet noch nicht getestet (siehe Einschraenkungen in `handover.md`). Ohne TURN scheitern strenge Netze wie bei der Web-Version.

## Nicht verifiziert

In der Entwicklungsumgebung ohne Android-SDK liessen sich weder `assembleDebug` noch `bundleRelease` bauen: `dl.google.com` (SDK-Download und Google-Maven mit dem Android-Gradle-Plugin) ist durch den Proxy gesperrt (403). Die Gradle-Konfiguration ist daher ungebaut und muss beim ersten lokalen Lauf geprueft werden.

## CI-Build

Der Workflow `.github/workflows/android.yml` baut bei Pull Requests, Pushes (auch auf main) und manuell (`workflow_dispatch`): `npm run build:app`, `cap sync`, `assembleDebug` und `bundleRelease`. Ohne Keystore-Secrets bleibt das AAB unsigniert; mit Secrets (siehe unten) werden AAB und `assembleRelease`-APK signiert. Er prueft per `aapt2 dump badging` auf der Debug-APK targetSdk 36 und dass `INTERNET` die einzige Berechtigung ist (die appInterne `*.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` aus AndroidX ist ausgenommen). APK und AAB liegen 7 Tage als Artefakt `android-build` am Lauf, die Groessen im Job-Summary. Gebaut wird mit JDK 21 (Temurin), Build-Tools 36.0.0 und Plattform android-36.

Nur bei manuellem Start (Actions > Android > Run workflow; Handy-Arbeit ruht) legt der Job `release` das Release `android-latest` (Pre-release) neu an (altes Release samt Tag wird vorher geloescht) und haengt `Puddlehold-Maze-debug.apk`, `Puddlehold-Maze-release.aab` und, falls signiert, `Puddlehold-Maze-release.apk` an.

## Download und Installation

Aktueller Build nach jedem Merge auf main: https://github.com/ledestru/maze/releases/tag/android-latest

1. Link am Handy im Browser oeffnen und `Puddlehold-Maze-debug.apk` herunterladen (kein Actions-Login, kein Zip).
2. Datei oeffnen; beim ersten Mal "Installation aus unbekannten Quellen" fuer den Browser zulassen.
3. Installieren.

**Hinweis Debug-APK:** Sie ist mit einem pro Build wechselnden Debug-Schluessel signiert. Ein Update ueber eine aeltere Version scheitert daher; die alte Version zuerst deinstallieren (lokale Spielstaende gehen verloren).

### Stabile Updates und Play Store (CI-Signierung)

Mit eigenem Keystore als Repo-Secrets wird zusaetzlich eine signierte `Puddlehold-Maze-release.apk` gebaut (gleicher Schluessel, Updates ohne Deinstallation), das AAB ist dann Play-tauglich.

```bash
# 1) Keystore erzeugen (falls noch nicht vorhanden, siehe oben)
mkdir -p ~/secure && keytool -genkeypair -v \
  -keystore ~/secure/irrgarten-upload.jks \
  -alias irrgarten-upload -keyalg RSA -keysize 4096 -validity 10000

# 2) Keystore als Base64 (eine Zeile) ausgeben und in die Zwischenablage legen
base64 -w0 ~/secure/irrgarten-upload.jks
```

Secrets anlegen unter https://github.com/ledestru/maze/settings/secrets/actions :

| Secret | Inhalt |
|---|---|
| `IRRGARTEN_KEYSTORE_BASE64` | Ausgabe von `base64 -w0` |
| `IRRGARTEN_KEYSTORE_PASSWORD` | Keystore-Passwort |
| `IRRGARTEN_KEY_ALIAS` | z. B. `irrgarten-upload` |
| `IRRGARTEN_KEY_PASSWORD` | Key-Passwort |

Fehlt eines der vier, laeuft der Build unsigniert wie bisher. Der Keystore wird nur temporaer im Runner dekodiert, nie ins Repo geschrieben und im Log maskiert.
