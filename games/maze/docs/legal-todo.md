# Rechtliches: Checkliste

**Vorlage, rechtlich prüfen.** Dieses Dokument und alle Texte in `src/legal/` sind eine sachliche Arbeitsgrundlage, keine Rechtsberatung. Vor der Veröffentlichung von einer fachkundigen Stelle (Anwalt, IT-Recht-Kanzlei, Verbraucherzentrale-Vorlage o. Ä.) prüfen lassen. Unsicherheiten sind unten mit **[unsicher]** markiert.

Stand der Texte: Entwurf. Solange Platzhalter offen sind, tragen die Rechtsseiten oben den Hinweis „Entwurf – vor Veröffentlichung rechtlich prüfen lassen“; er verschwindet automatisch, sobald alle Angaben eingetragen sind.

**Aktueller Stand (21.10.2026):** Kein Verkauf, daher `imprint: false`. Die App und `puddlehold.com/maze/legal/` zeigen nur die Datenschutzerklärung mit `contact@puddlehold.com`, ohne Namen, keine Anschrift, kein Telefon, keine USt-IdNr. Vor einem Verkauf (Play Store, Steam, Werbung, Spenden) `imprint: true` setzen, Name, Anschrift und zweiten Kontaktweg eintragen, `imprintUrl` setzen und `npm run gen:legal` ausführen.

## 1. Was einzutragen ist

Alles in **einer** Datei: `src/legal/config.ts`. Optionale Felder auf `null` setzen, wenn sie nicht zutreffen.

| Feld | Bedeutung / Hinweis |
|---|---|
| `entityType` | `'person'` (Einzelunternehmer, natürliche Person) oder `'company'` (GmbH, UG, GbR, …) |
| `name` | Vollständiger Name bzw. Firma inkl. Rechtsformzusatz |
| `legalForm`, `representatives` | Nur bei `company` (Rechtsform, Vertretungsberechtigte, z. B. Geschäftsführer); sonst `null` |
| `imprint` | `true` blendet das Impressum ein (Pflicht bei geschäftsmäßigem Angebot); dann sind Anschrift und zweiter Kontaktweg Pflicht |
| `street`, `zipCity`, `country` | Ladungsfähige Anschrift, nur für das Impressum. Ein Postfach genügt nicht. Ohne Impressum `null`. |
| `email` | Pflicht (schnelle elektronische Kontaktaufnahme) |
| `phone` oder `contactUrl` | Mit Impressum mindestens einer der beiden als zweiter Kontaktweg; der andere `null` |
| `vatId` | USt-IdNr., falls vorhanden; sonst `null` (Kleinunternehmer ohne USt-IdNr.) |
| `register` | Handelsregister (Gericht + Nummer), falls eingetragen; sonst `null` |
| `vsb` | Verbraucherstreitbeilegung: `'none'` (keine Angabe), `'unwilling'` (nicht bereit/verpflichtet) oder `'willing'` (bereit, dann `vsbBody` mit Name und Anschrift der Stelle). **[unsicher]** Ob eine Hinweispflicht nach § 36 VSBG besteht, hängt u. a. von der Beschäftigtenzahl ab (Schwelle 10); bei `'none'` entfällt der Abschnitt. Die EU-OS-Plattform wurde zum 20.07.2025 eingestellt und wird nicht mehr genannt. |
| `supervisoryAuthority` | Zuständige Landesdatenschutzbehörde (nach Sitz), Name und Anschrift/URL |
| `asOf` | Datum der Texte, `JJJJ-MM-TT` |
| `privacyUrl`, `imprintUrl` | `privacyUrl` ist gesetzt (puddlehold.com). `imprintUrl` ist `null`, solange das Impressum aus ist. |

Danach:

```bash
npm run check:legal   # listet offene Platzhalter, scheitert solange welche übrig sind (vor dem Release, nicht in der CI)
npm run gen:legal     # schreibt public/legal/*.html neu (committen)
npm test
```

Nach Abhängigkeitsänderungen: `npm run gen:licenses` (aktualisiert `src/legal/licenses.json`, committen). Der Test `legal.test.ts` schlägt an, wenn Lizenzliste, Relay-Liste oder STUN-Liste nicht mehr zu den installierten Paketen passen.

Weitere Punkte:

- [ ] Impressum und Datenschutzerklärung nach dem Eintragen von einer fachkundigen Stelle prüfen lassen.
- [ ] GitHub Pages: nach dem Deploy `https://puddlehold.com/maze/legal/privacy.html` und `…/imprint.html` im Browser prüfen (DE und `.en.html`).
- [ ] Impressum muss „leicht erkennbar, unmittelbar erreichbar, ständig verfügbar“ sein: in der App über Startmenü → Rechtliches oder das Info-Symbol neben dem Gebietsnamen in der Icon-Leiste (Impressum 2 Taps vom Menü, 2 Taps im Spiel). Im Store-Eintrag zusätzlich die Datenschutz-URL und Kontakt-E-Mail angeben.
- [ ] Die Anschrift im Impressum ist öffentlich. Wer das nicht will: Impressumsdienst/Geschäftsadresse nutzen (muss ladungsfähig sein).
- [ ] Android: Die Abhängigkeiten aus Gradle (AndroidX, Capacitor-Android-Bibliothek, überwiegend Apache-2.0) sind in der In-App-Lizenzliste nicht enthalten, nur die JS-/Schrift-Pakete und `@capacitor/*`. **[unsicher]** Ob eine Nennung nötig ist, mit der Prüfung klären (Option: Gradle-Plugin `com.google.android.gms.oss-licenses` oder Handliste).

## 2. Tatsächlich genutzte Drittdienste im Mehrspielermodus

Aus `node_modules/trystero` (0.26.0, exakt gepinnt) und per Test abgesichert:

- **Signalisierung (Nostr-Relays, WSS):** Trystero wählt aus 29 Standard-Relays deterministisch 5 anhand der App-ID `irrgarten-wacht`: `testr.nymble.world`, `nostrcity-club.fly.dev`, `0x-nostr-relay.fly.dev`, `relay.nostr.dev.br`, `relay.piazza.today`. Betreiber und Standorte sind unbekannt, öffentliche Relays ohne Vertrag.
- **STUN (UDP):** `stun.l.google.com:19302`, `stun1.l.google.com:19302`, `stun2.l.google.com:19302` (Google) und `stun.cloudflare.com:3478` (Cloudflare). Kein TURN-Server konfiguriert.
- **Mitspieler (WebRTC-DataChannel):** sieht die IP-Adresse des Gegners (Peer-to-Peer).
- Relays sehen: IP-Adresse, Zeitpunkt, SHA-Hash des Raumcodes als Topic, SDP-Nachrichten verschlüsselt mit einem aus App-ID und Raumcode abgeleiteten Schlüssel (kein starker Schutz, der Code ist 4 Zeichen). Über die Datenverbindung fließen nur Spieldaten (Held, Türme, Gegner, Leben, Gold, Welle), keine Namen, kein Chat.
- Verbindung entsteht erst nach Tippen auf „Spiel erstellen“/„Beitreten“. Einzelspieler sendet nichts.
- Optionen, falls die Drittrelays rechtlich oder qualitativ stören: (a) eigenes Relay/TURN betreiben (löst Drittland-Frage, kostet Betrieb), (b) Relays per `relayUrls` auf wenige, bekannte Betreiber festlegen, (c) so lassen und klar benennen (aktueller Stand). Empfehlung: erst (c), nach Prüfung entscheiden.

## 3. Play Console

### 3.1 Datensicherheit (Data safety), Vorschlag

Annahme: Die App sendet nichts an uns; es gibt keine eigenen Server. Die IP-Adresse geht im Mehrspielermodus an Dritte (Relays, STUN, Mitspieler). **[unsicher]** Google definiert „Erheben“ als Übertragung von Daten vom Gerät, die von der App oder einem SDK ausgeht; „Teilen“ als Übertragung an Dritte. Eine Übertragung, die der Nutzer bewusst auslöst und die direkt zum Dienst gehört, kann als Ausnahme gelten (z. B. „Übertragung an Dienstleister“ oder „vom Nutzer initiiert“); ob das für WebRTC-Verbindungen greift, im Zweifel konservativ als „erhoben und geteilt“ angeben. Die vorsichtige Variante steht in der Tabelle.

| Frage | Vorschlag |
|---|---|
| Erhebt oder teilt die App Nutzerdaten? | Ja (vorsichtig), wegen IP-Adresse im Mehrspielermodus **[unsicher]** |
| Daten bei der Übertragung verschlüsselt? | Ja (WSS zu den Relays, WebRTC-DataChannel DTLS-verschlüsselt). STUN ist unverschlüsselt (UDP), nur IP/Port. |
| Können Nutzer die Löschung verlangen? | Nicht zutreffend / keine Daten bei uns gespeichert; Kontakt-E-Mail nennen |
| Datentyp: Geräte- oder andere IDs (Gerätekennung, Ad-ID, …) | Nein. Trystero erzeugt eine zufällige Peer-ID pro Sitzung (nicht gespeichert, kein Gerätebezug) **[unsicher]**: konservativ nicht als Geräte-ID melden, aber mit der Prüfung klären |
| Datentyp: IP-Adresse | Google führt IP-Adressen unter „Geräte- oder andere IDs“ nicht gesondert auf. **[unsicher]** Konservativ „Geräte- oder andere IDs“ → Erhoben: ja (nur Mehrspieler) → Geteilt: ja (mit Relays/STUN-Betreibern und Mitspieler) → Zweck: App-Funktionalität → optional: nein (Mehrspieler ist optional) → Nicht verknüpft mit Identität, nicht für Werbung |
| Standort, Kontakte, Fotos, Audio, Finanzdaten, Gesundheit, Nachrichten, Browserverlauf, Aktivitäten in der App, Absturzprotokolle, Diagnose | Nein (keine Analyse-/Crash-SDKs) |
| Persönliche Daten (Name, E-Mail, Nutzer-IDs) | Nein, keine Konten |
| Datenschutzerklärung-URL | `https://puddlehold.com/maze/legal/privacy.html` |

Weitere Erklärungen im Formular: Berechtigungen nur `INTERNET`; Käufe laufen über Google Play (Einmalkauf, keine In-App-Käufe).

### 3.2 Inhaltsfreigabe (Altersfreigabe, IARC-Fragebogen), Vorschlag

| Frage | Antwort |
|---|---|
| Kategorie | Spiel |
| Gewalt | Ja, stilisierte Fantasy-Gewalt (Türme beschießen Gegner, keine Blut-/Gore-Darstellung); das Spiel zeigt keine realistische Gewalt gegenüber Menschen **[unsicher]**: Gegner sind Mittelalter-Figuren (Bettler, Ritter …) und fallen ohne Blut. Im Zweifel „Gewalt: ja, Fantasy/Cartoon“ wählen |
| Blut, Sexualität, Nacktheit, Sprache, Drogen, Glücksspiel (auch simuliert), Angst/Horror | Nein |
| Nutzerinteraktion | Mehrspieler 1 gegen 1 ohne Chat, ohne Nutzerinhalte und ohne Namen; Mitspieler sehen nur Spielzustand und IP-Adresse (WebRTC). Frage „Kann der Nutzer mit anderen interagieren?“: Ja (Mehrspieler); „Nutzergenerierte Inhalte teilen?“: Nein; „Standort teilen?“: Nein; „Digitale Käufe?“: Nein (nur Einmalkauf der App selbst) |
| Erwartetes Ergebnis | typischerweise PEGI 7 / USK 6 / ESRB Everyone 10+ **[unsicher]**, bestimmt der Fragebogen |

### 3.3 Weitere App-Inhalte

| Formular | Antwort |
|---|---|
| Zielgruppe und Inhalte | Zielaltersgruppe **13+ bzw. 16+** (nicht „unter 13“); **nicht** für Kinder entwickelt, kein Teil des „Designed for Families“-Programms. Hinweis: Wird eine Kinder-Altersgruppe angekreuzt, greifen zusätzliche Families-Richtlinien. Die Datenschutzerklärung nennt „nicht gezielt an Kinder unter 16“; Altersgruppe in der Console dazu passend wählen. |
| Werbung | „Enthält keine Werbung“ |
| App-Zugriff | Alle Funktionen ohne Anmeldung nutzbar |
| Preis | Kostenpflichtig, Einmalkauf 2,99 €; keine In-App-Produkte. Preis lässt sich später nicht auf „kostenlos“ ändern. |
| Finanzfunktionen, Gesundheit, Regierungs-App, Nachrichten-App | Nein |
| Datenschutzerklärung | URL aus 3.1 |
| Kontaktdaten Store-Eintrag | E-Mail (öffentlich), optional Website; Anschrift im Händlerprofil (siehe 3.4) |

### 3.4 Händlerstatus / DSA (Digital Services Act)

- Du bietest als Gewerbetreibender entgeltlich an: In der Play Console **„Händler“ (Trader)** wählen, nicht „Nicht-Händler“.
- Händler müssen ihre Kontaktdaten **öffentlich** im Store-Eintrag zeigen lassen: Name/Firma, Anschrift, Telefonnummer und E-Mail. Google verifiziert diese (ggf. Ausweis/Gewerbenachweis/Telefon). Die Telefonnummer wird bei Händlern angezeigt, auch wenn das Impressum nur ein Kontaktformular nennt. **[unsicher]** Details und Pflichtangaben laufen bei Google laufend nach, in der Console prüfen.
- Entwicklerkonto-Typ (Privatperson vs. Organisation) hängt am Gewerbe: Für Gewerbetreibende ist ein Organisationskonto üblich (ggf. D-U-N-S-Nummer nötig). Neue Privatkonten unterliegen einer Testpflicht (geschlossener Test mit mehreren Testern über mehrere Wochen vor der Produktionsfreigabe). **[unsicher]** Aktuelle Google-Regeln in der Console prüfen; die Entscheidung gehört in `docs/android-release.md`.
- Impressum und Händlerangaben in Google Play müssen zueinander passen.

### 3.5 Steuern / Zahlungen (nur als Hinweis, nicht Teil der App-Texte)

- Verkauf über Google Play: Google zieht Umsatzsteuer je Land ein (Marketplace-Facilitator) bzw. weist sie aus; trotzdem Einnahmen im eigenen Gewerbe erklären. Steuerberater fragen. **[unsicher]**

## 4. Offene Entscheidungen

1. **Nutzungsbedingungen** (`terms`): sind in der App enthalten, aber nicht als eigene statische Seite. Optional: weglassen (Google Play hat eigene Standard-EULA) oder zusätzlich als `public/legal/terms.html` erzeugen. Empfehlung: in der App lassen, nur nach Prüfung.
2. **Kinder:** Zielgruppe 13+/16+ vs. gezielt Kinder. Empfehlung: nicht für Kinder (siehe oben), da WebRTC-IP-Weitergabe an Dritte sonst problematisch.
3. **Drittrelays:** siehe Abschnitt 2.
4. **Lizenzliste Android-Seite** (Gradle-Abhängigkeiten): siehe Abschnitt 1.
