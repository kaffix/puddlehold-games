# CLAUDE.md – Puddlehold: Zaunwacht (Ordner `games/maze`)

## Projekt

Zaunwacht: Tower-Defense im Mittelalter-Setting mit den Modi Zaunwacht (15 Wellen, Karten) und Klassisch (das alte Maze, 30 Wellen, Gem-TD-Stil). Stack: Vite + TypeScript + Phaser 4, Vitest, Playwright (Python), Deployment auf GitHub Pages unter `puddlehold.com/zaun/` aus dem Monorepo `ledestru/puddlehold` (Ordner `games/maze`; das alte Repo `ledestru/maze` ist archiviert, `/maze/` leitet nach `/zaun/`), Mehrspieler über Trystero. Plattform: vor allem Smartphones im Browser (Hochformat, Seitenverhältnis wie 20:9-Handys); Desktop-Browser (1280×720 bis 2560×1440) zusätzlich im Querformat-Layout. Stand und Plan: `handover.md`. Das alte Spiel liegt unverändert in `reference/legacy.html` und dient als Referenz für Verhaltensgleichheit.

Entscheidungen des Auftraggebers:
- Nur GitHub Pages, kein Claude-Artefakt-Betrieb mehr.
- Grafik: nicht überladen, Richtung Stronghold 2 HD, passend zur bestehenden Art.
- `versions/singleplayer-v8.html` bleibt nur archiviert.
- Puddlehold-Stand 19.10.2026: Hauptseite puddlehold.com, Menü mit „← Alle Spiele“, eigenes Favicon, Menüstil wie Hauptseite. Rechtstexte (Impressum, Datenschutz) liegen zentral auf puddlehold.com; das Spiel verlinkt sie und zeigt in der App dieselben Texte. Namen „Hero Siege“ und „Feudal“ nicht mehr verwenden.

## Arbeitsweise in diesem Projekt

- Sprache: Deutsch, sachlich, präzise, strukturiert; keine Floskeln.
- Oberstes Ziel ist tokenoptimierter Verbrauch. Die Hauptsession ist Projektleiter und bleibt schlank; inhaltliche Arbeit wird an Subagents mit dem passenden Modell delegiert.
- Der Auftraggeber ist zugleich Stakeholder. Anforderungen werden erfasst, bei Unklarheit kurz rückgefragt, sonst mit einem genannten Default umgesetzt.
- Ergebnisse knapp melden: was fertig ist, was geprüft wurde, was offen ist.

### Subagent-Einsatz

- Umsetzung überwiegend durch Sonnet und Haiku; Opus nur, wo es wirklich komplex ist.
- Höchstens gleichzeitig: (a) 2 Sonnet und 3 Haiku, oder (b) 1 Sonnet, 1 Opus und 2 Haiku.
- Parallele Agents erhalten getrennte Dateien, damit es keine Konflikte gibt.

### Kommunikationsregel

- Der Auftraggeber spricht nur mit der Hauptsession (Projektchat) und liest Threads (Subagents) nicht aktiv. Threads richten Rückfragen und Entscheidungsbedarf nicht an den Auftraggeber, sondern melden sie der Hauptsession: knapp, mit Optionen und Empfehlung. Die Hauptsession stellt dem Auftraggeber daraus interaktive Fragen und steuert die Threads.
- Thread-Antworten sind Berichte an die Hauptsession: Ergebnis, Befunde, offene Entscheidungen mit Optionen. Keine Fragen an den Auftraggeber im Thread, kein Warten auf Antworten im Thread. Wo ein Default sinnvoll ist, mit Default weiterarbeiten und den Default nennen.

## Leitlinien

Default; begründete Abweichung ist erlaubt und wird kurz genannt.

- HerpDerp v6 (`HERPDERP-V6.md` in `ledestru/siege`): für Maze gelten nur Sprites, Ton und die gemeinsamen Einstellungen (`ph.lang`, `ph.audio`); Grafik-Engine bleibt Phaser.
- Push, Deploy, Live-Zugriffe, Ausgaben und destruktives Aufräumen nur mit ausdrücklichem Go. Lokale Schritte (Builds, Tests, Branches, Commits) sind freigegeben.
- Status möglichst getrennt melden: lokal / committed / gepusht / deployed / live-verifiziert / blockiert.
- Delegation mit klarem Scope, Verboten und Rückgabe (geänderte Dateien, Checks, Push-Status). Ergebnisse vor Integration prüfen.
- Scope nicht stillschweigend erweitern; Erweiterungen als Vorschlag mit Nutzen.
- Fremde Branches/Worktrees nicht löschen; kein Force-Push ohne Auftrag. AGENTS.md des Ziel-Repos zuerst lesen (sofern vorhanden).
- Code-Kommentare Englisch, knapp, nur das Warum.
- Commits Englisch, Imperativ, Conventional Commits, klein.
- UI-Texte kurz und sachlich, DE/EN per i18n.
- Secrets nie committen, nur `*.example`-Konfig. Sicherheitskritische Logik mit Tests.
- Neue Abhängigkeiten oder Basisordner kurz begründen.
- Formatstandard folgt dem noch zu bewertenden Stack.
- Befehle für den Auftraggeber als Copy-Paste-Block.

## Befehle

```bash
npm test            # Vitest
npm run typecheck   # tsc --noEmit
npm run build       # Typecheck + Vite-Build nach dist/
npm run preview     # Vorschau auf Port 8765 (Basis /zaun/)
npm run build:app   # Web-Build für die Android-App (Basis ./, ohne Service Worker)
npm run cap:sync    # build:app + npx cap sync android
npm run android:assets  # Icons/Splash aus public/icons/icon-512.png ableiten
cd android && ./gradlew bundleRelease   # AAB, siehe docs/android-release.md
python tests/test_mehrspieler.py   # Playwright-Skripte, Ziel per GAME_URL
```
