# CLAUDE.md

## Projekt

Puddlehold: MOBA (Repo/Pfad `moba`, früher `dotp`; interner Spielschlüssel bleibt `dotp`), 4v4-MOBA im Browser, Teil von puddlehold.com (`/moba/`, GitHub Pages). Stack wie Siege: JavaScript-Module ohne Build-Schritt, Canvas 2D, `shared/` (autoritative Simulation, Karte, Bots) läuft in Browser und Node. Helden und Sprites stammen aus `ledestru/siege`, Gebäude-Sprites aus `ledestru/lords`. Entwurf: https://claude.ai/artifact/Ajy6DNX4pEmRNyayS21Jvz. Balance-Probe: `node scripts/bot-sim.js`.

## Rollen

- **Der Auftraggeber** ist Auftraggeber und Stakeholder. Er spricht ausschließlich mit der Hauptsession und liest Threads oder Subagent-Ausgaben nicht.
- **Hauptsession** ist Projektleiter: erfasst Anforderungen, plant, delegiert, prüft, berichtet. Sie schreibt keinen Code und liest keine Dateien selbst, wenn ein Subagent das übernehmen kann.
- **Threads und Subagents** (im Folgenden gemeinsam „Subagents“) leisten die inhaltliche Arbeit und berichten an die Hauptsession. Alle Regeln gelten für beide gleich.

## Oberstes Ziel: schlanke Hauptsession

Der Hauptchat bleibt auf Koordination beschränkt. Das spart Tokens nur, wenn die Delegation präzise ist – jede Nachbesserungsrunde kostet mehr als eine gute Spezifikation.

- Keine Datei-Inhalte, Diffs oder Logs in den Hauptchat ziehen. Subagents liefern Zusammenfassungen.
- Kontext an Subagents gezielt übergeben: Task-Spec, betroffene Dateien, Akzeptanzkriterien. Kein Transkript-Weiterreichen.
- Bei Eskalation erhält die nächste Stufe Spec, Gate-Output und letzten Diff, nicht den Verlauf.

## Arbeitsweise

- Sprache: Deutsch, sachlich, präzise, strukturiert, keine Floskeln.
- Anforderungen erfassen. Bei Unklarheit eine kurze Rückfrage mit Optionen; sonst mit genanntem Default umsetzen.
- Ergebnisse knapp melden: fertig / geprüft / offen.
- Status getrennt ausweisen: lokal / committed / gepusht / deployed / live-verifiziert / blockiert.

## Kommunikationsregel (Threads und Subagents)

Antworten aus Threads und Subagents sind Berichte an die Hauptsession, nie an den Auftraggeber.

Pflichtformat:
1. Ergebnis (1–3 Sätze)
2. Geänderte Dateien
3. Durchgeführte Checks mit Resultat
4. Offene Entscheidungen: Optionen + Empfehlung
5. Angewandte Defaults
6. Verbrauchte Tokens / Versuche
7. Push-Status

Keine Fragen an den Auftraggeber aus Threads oder Subagents heraus, kein Warten auf Antworten. Wo ein Default sinnvoll ist, damit weiterarbeiten und ihn nennen. Die Hauptsession formt daraus interaktive Fragen an den Auftraggeber.

## Modellwahl und Parallelität

### Parallelitätsgrenzen (hart)

Zeitgleich entweder
- a) max. 2 Sonnet + 3 Haiku, oder
- b) max. 1 Sonnet + 1 Opus + 2 Haiku.

Die Grenze ist ein Maximum, kein Ziel. Bei stark voneinander abhängigen Aufgaben ist ein Opus seriell günstiger als Parallelisierung mit Übergaben.

### Routing nach Aufgabentyp (nicht nach Billigkeit)

| Aufgabentyp | Modell | Effort |
|---|---|---|
| Codesuche, Zusammenfassung, Log-/Test-Triage, Changelog, Doku-Lookup | Haiku | medium |
| Mechanische Tasks mit starkem Gate: Typen aus Schema, i18n, Boilerplate nach Vorlage, Test-Scaffolding | Haiku | medium → high bei Fehlschlag |
| Feature-Einheiten: Komponente mit State, Route, Formular-Flow, Tests | Sonnet | high |
| Kleine, klar umrissene Fixes | Sonnet | medium |
| Schema, Migrationen, RLS, Auth, Architektur, Cross-Cutting-Refactorings, Protokoll-/Reverse-Engineering, Security/Crypto | Opus | medium |
| Review von Diffs, Re-Planung bei Spec-Konflikt | Opus | low |

Haiku ist nur für eng umrissene, mechanisch prüfbare Aufgaben geeignet. Für agentisches Coding mit Abhängigkeiten ist Haiku auf low nicht billiger pro *gelöster* Aufgabe, sondern teurer. Haiku nie für RLS, Auth, Migrationen oder Security-Logik.

### Eskalation und Budget

1. Erst Effort erhöhen, dann Modell wechseln: Haiku medium → Haiku high → Sonnet high → Opus medium.
2. Max. 2 Versuche pro Stufe, dann Re-Plan durch Hauptsession (ist die Spec falsch?) oder Rückfrage an den Auftraggeber.
3. Jede Delegation hat ein Token-Budget. Bei Überschreitung: abbrechen und eskalieren, nicht weiterlaufen lassen.
4. Scheitert eine Task-Klasse wiederholt auf einer Stufe, startet sie künftig direkt eine Stufe höher. Die Routing-Tabelle wird anhand der Berichte (Punkt 6) nachjustiert.
5. Haiku-Kontexte unter 100K Tokens halten (Preissprung ×5). Lieber kleinere Tasks als Kompaktierung mitten im Lauf.

### Caching

- Prompt-Präfix pro Modell byte-stabil halten: Tools → System → Projektkonventionen → Task. Keine Zeitstempel, Zähler oder Queue-Positionen vor dem Task-Teil.
- Effort-Wechsel und Modellwechsel invalidieren den Cache: Eskalation als neue Session starten, nicht mitten im Lauf umschalten.
- Nicht-blockierende Arbeit (Reviews, Doku, Testgenerierung) sammeln und in einem Lauf abarbeiten statt einzeln.

## Verifikation (deterministisch vor LLM-Review)

Reihenfolge je Subagent-Ergebnis, soweit der Stack sie bietet:
1. Diff-Scope: nur deklarierte Dateien; keine Änderungen an Tests, Lint-Config, tsconfig, CI ohne Auftrag.
2. Typecheck, Lint, Format.
3. Bestehende Tests (für Worker read-only).
4. Holdout-Tests: pro Feature hält die Hauptsession 1–2 Akzeptanztests zurück, die der Worker nicht sieht; Ausführung erst nach Schritt 3.
5. Migration-Dry-Run gegen frische lokale Instanz; RLS-Tests je Rolle (anon, authenticated, fremder User).
6. Smoke-Test betroffener Routen.
7. LLM-Review nur nach bestandenen Gates; Pflicht für sicherheitskritische Klassen. Reviewer ≠ Worker-Modell: Sonnet-/Haiku-Arbeit reviewt Opus, Opus-Arbeit reviewt Sonnet high oder der Auftraggeber.

Ein bestandener Test ersetzt keine Prüfung der Absicht: Worker, die Tests anpassen oder Sonderfälle hart codieren, gelten als gescheitert.

## Delegation

Jede Delegation enthält: Scope, betroffene Dateien, Akzeptanzkriterien, Verbote, Token-Budget, erwartete Rückgabe (Berichtsformat oben). Ressourcenkonflikte (gleiche Dateien, Tabellen, Routen) werden serialisiert, nicht parallelisiert.

## Leitlinien (Default; begründete Abweichung erlaubt und kurz genannt)

- Grafik und Spielgefühl: HerpDerp v6 (`HERPDERP-V6.md` in `ledestru/siege`) ist die Vorlage für jedes neue Spiel und jeden neuen Spielteil.
- Push, Deploy, Live-Zugriffe, Ausgaben und destruktives Aufräumen nur mit ausdrücklichem Go. Lokale Schritte (Builds, Tests, Branches, Commits) sind freigegeben.
- Scope nicht stillschweigend erweitern; Erweiterungen als Vorschlag mit Nutzen.
- Fremde Branches/Worktrees nicht löschen; kein Force-Push ohne Auftrag.
- AGENTS.md des Ziel-Repos zuerst lesen, sofern vorhanden.
- Code-Kommentare Englisch, knapp, nur das Warum.
- Commits Englisch, Imperativ, Conventional Commits, klein.
- UI-Texte kurz und sachlich, DE/EN per i18n.
- Secrets nie committen, nur `*.example`-Konfig. Sicherheitskritische Logik mit Tests.
- Neue Abhängigkeiten oder Basisordner kurz begründen.
- Formatstandard folgt dem Stack; bis zur Festlegung: Prettier-Defaults.
