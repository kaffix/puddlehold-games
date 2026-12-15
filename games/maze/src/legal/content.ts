/* Legal texts (imprint, privacy, terms) in German and English, built from LEGAL/NETWORK in config.ts.
   Pure data, no DOM: rendered by ui/legalView.ts in the app and by scripts/gen-legal-pages.mjs into public/legal/. */
import { LEGAL, NETWORK, openPlaceholders, type LegalConfig } from './config.ts';

export type LegalLang = 'de' | 'en';
export type LegalDocId = 'imprint' | 'privacy' | 'terms';
export interface LegalSection { h: string; p?: string[]; ul?: string[] }
export interface LegalDoc {
  id: LegalDocId;
  title: string;
  /** Draft notice; only present while placeholders are open. */
  draft?: string;
  sections: LegalSection[];
}

export const ALL_DOC_IDS: readonly LegalDocId[] = ['imprint', 'privacy', 'terms'];
/** Documents shown for a config: the imprint only when it is switched on. */
export const docIds = (cfg: LegalConfig = LEGAL): LegalDocId[] => ALL_DOC_IDS.filter((id) => id !== 'imprint' || cfg.imprint);
export const DOC_IDS: readonly LegalDocId[] = docIds();
const DRAFT = { de: 'Entwurf – vor Veröffentlichung rechtlich prüfen lassen', en: 'Draft – have this reviewed legally before publication' };
const GOOGLE_PRIVACY = 'https://policies.google.com/privacy';
const GOOGLE_PLAY_TERMS = 'https://play.google.com/about/play-terms/';

export function formatDate(iso: string, lang: LegalLang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return lang === 'de' ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

function address(c: LegalConfig): string[] {
  return [c.name, c.street, c.zipCity, c.country].filter((x): x is string => !!x);
}
function contactLines(c: LegalConfig, lang: LegalLang): string[] {
  const de = lang === 'de';
  const out = [`${de ? 'E-Mail' : 'Email'}: ${c.email}`];
  if (c.phone) out.push(`${de ? 'Telefon' : 'Phone'}: ${c.phone}`);
  if (c.contactUrl) out.push(`${de ? 'Kontaktformular' : 'Contact form'}: ${c.contactUrl}`);
  return out;
}

function imprint(c: LegalConfig, lang: LegalLang): LegalDoc {
  const de = lang === 'de';
  const company = c.entityType === 'company';
  const sections: LegalSection[] = [
    { h: de ? 'Anbieter' : 'Provider', p: [address(c).join('\n')] },
  ];
  if (company) {
    sections[0]!.p!.push(`${de ? 'Rechtsform' : 'Legal form'}: ${c.legalForm}`);
    sections[0]!.p!.push(`${de ? 'Vertretungsberechtigt' : 'Represented by'}: ${c.representatives}`);
  }
  sections.push({ h: de ? 'Kontakt' : 'Contact', p: [contactLines(c, lang).join('\n')] });
  const reg: string[] = [];
  if (c.register) reg.push(`${de ? 'Registereintrag' : 'Commercial register'}: ${c.register}`);
  if (c.vatId) reg.push(`${de ? 'Umsatzsteuer-Identifikationsnummer nach § 27a UStG' : 'VAT ID (section 27a UStG)'}: ${c.vatId}`);
  if (reg.length) sections.push({ h: de ? 'Register und Steuern' : 'Register and tax', p: [reg.join('\n')] });
  if (c.vsb === 'willing') {
    sections.push({
      h: de ? 'Verbraucherstreitbeilegung' : 'Consumer dispute resolution',
      p: [de
        ? `Wir sind bereit, an einem Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen. Zuständig ist: ${c.vsbBody}`
        : `We are willing to take part in dispute resolution proceedings before a consumer arbitration body. Competent body: ${c.vsbBody}`],
    });
  } else if (c.vsb === 'unwilling') {
    sections.push({
      h: de ? 'Verbraucherstreitbeilegung' : 'Consumer dispute resolution',
      p: [de
        ? 'Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.'
        : 'We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration body.'],
    });
  }
  return { id: 'imprint', title: de ? 'Impressum' : 'Legal notice', sections };
}

function privacy(c: LegalConfig, lang: LegalLang): LegalDoc {
  const de = lang === 'de';
  const sections: LegalSection[] = de ? [
    {
      h: '1. Verantwortlicher',
      p: [
        `Verantwortlich für die Datenverarbeitung im Sinne der DSGVO ist:\n${(c.name ? address(c) : ['der Betreiber von puddlehold.com (Name und Anschrift: puddlehold.com/impressum.html)']).join('\n')}\n${contactLines(c, lang).join('\n')}`,
        `Diese Erklärung gilt für die App „${c.appName}“ (Android) und die Webversion. Stand: ${formatDate(c.asOf, lang)}.`,
      ],
    },
    {
      h: '2. Kurzfassung',
      ul: [
        'Keine Registrierung, keine Konten, keine Werbung, keine In-App-Käufe, keine Analyse- oder Tracking-Dienste.',
        'Wir betreiben keinen eigenen Spielserver. Personenbezogene Daten speichern wir nicht; die Webversion sendet nur anonyme Spielstatistiken (Abschnitt 6).',
        'Im Einzelspielermodus der Webversion werden nach einer echten Partie anonyme Statistikwerte gesendet (Abschnitt 6); die Android-App sendet nichts.',
        'Eine Verbindung ins Internet entsteht nur im Mehrspielermodus (Abschnitt 4) und bei den anonymen Statistiken der Webversion (Abschnitt 6).',
      ],
    },
    {
      h: '3. Lokale Speicherung auf deinem Gerät',
      p: [
        'Die App speichert deine Einstellungen für Ton, Musik und Sprache im lokalen Speicher des Geräts (localStorage). Das sind keine personenbezogenen Daten. Sie verlassen dein Gerät nicht und dienen nur dazu, deine Einstellung beim nächsten Start wiederherzustellen (§ 25 Abs. 2 Nr. 2 TDDDG). Du löschst sie, indem du die App-Daten löschst oder die App deinstallierst.',
        'Spielstände werden nicht gespeichert. Für die Statistiken (Abschnitt 6) wird nichts im Browser gespeichert.',
      ],
    },
    {
      h: '4. Mehrspielermodus (1 gegen 1)',
      p: [
        'Die Verbindung entsteht erst, wenn du „Spiel erstellen“ oder „Beitreten“ antippst. Das Spiel nutzt dafür WebRTC mit der Bibliothek Trystero. Es gibt keinen Spielserver; die Spieldaten laufen direkt zwischen den Geräten der beiden Spieler.',
        'Welche Daten fließen und an wen:',
      ],
      ul: [
        `Signalisierungs-Relays (Nostr): Dein Gerät verbindet sich mit fünf öffentlichen Relays, um den Mitspieler zu finden: ${NETWORK.relays.join(', ')}. Sie sehen deine IP-Adresse, den Zeitpunkt und einen aus dem Raumcode gebildeten Hash. Die Verbindungsnachrichten sind mit einem aus dem Raumcode abgeleiteten Schlüssel verschlüsselt; das schützt vor zufälligem Mitlesen, ist aber keine starke Zugangssicherung.`,
        `STUN-Server: Um deine öffentliche IP-Adresse für die direkte Verbindung zu ermitteln, fragt dein Gerät diese Server an: ${NETWORK.stun.map((s) => s.replace('stun:', '')).join(', ')} (Google und Cloudflare). Sie sehen dabei deine IP-Adresse und Portnummer. Ein TURN-Server wird nicht verwendet.`,
        'Mitspieler: Der Mitspieler erhält über die direkte Verbindung deine IP-Adresse sowie die Spieldaten (Raumcode, Heldenwahl, Stand von Türmen, Gegnern, Leben und Gold). Namen, Chat oder Kontodaten gibt es nicht.',
      ],
    },
    {
      h: '5. Zweck, Rechtsgrundlage und Speicherdauer',
      p: [
        'Zweck ist allein, die von dir gewünschte Mehrspieler-Verbindung herzustellen und das Spiel durchzuführen. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Erfüllung des Nutzungsvertrags).',
        'Wir speichern diese Daten nicht und erhalten sie nicht. Die Verbindung endet, wenn du das Spiel verlässt. Die Relays und STUN-Server werden von Dritten betrieben und liegen außerhalb unserer Kontrolle; wie lange sie Daten vorhalten, richtet sich nach deren Betreibern. Bei den Relays ist der Standort nicht bekannt. Google und Cloudflare verarbeiten Daten gegebenenfalls in den USA oder anderen Drittländern. Wenn du das nicht möchtest, nutze nur den Einzelspielermodus.',
      ],
    },
    {
      h: '6. Puddlehold Chronik (anonyme Statistik, nur Webversion)',
      p: [
        'Die Webversion sendet am Ende einer echten Partie (ab 60 Sekunden) rein anonyme Statistikwerte an den Dienst „Puddlehold Chronik“: Spiel, Modus, Spieldauer, Ergebnis, Kills, erreichte Welle, gewählter Held, Schwierigkeit. Es werden keine Namen und keine Kennung übertragen, wir speichern keine IP-Adresse und nichts im Browser. Die Summen werden auf puddlehold.com angezeigt. Der Dienst läuft bei Cloudflare (Workers/D1, Cloudflare Inc., USA, EU-US Data Privacy Framework); Cloudflare verarbeitet technisch die IP-Adresse, wir speichern sie nicht.',
        'Solange die Webversion geöffnet ist, meldet sie außerdem etwa jede Minute, dass gerade ein Spieler im Menü oder in einer Partie ist (Live-Anzeige auf puddlehold.com). Dafür nutzt der Tab eine zufällige Sitzungsnummer nur im Arbeitsspeicher; sie wird nicht im Browser gespeichert und verfällt mit dem Schließen des Tabs. Einträge werden nach wenigen Minuten gelöscht.',
        'Rechtsgrundlage ist unser berechtigtes Interesse an anonymer Zählung (Art. 6 Abs. 1 lit. f DSGVO). Speicherdauer: 24 Monate. Die Werte sind nicht auf dich zurückführbar. Einzelheiten: https://puddlehold.com/datenschutz.html#chronik',
        'Bestenliste: Erreicht dein Ergebnis die zehn besten, kannst du am Ende freiwillig einen Spitznamen (3–10 Zeichen) eintragen. Gespeichert werden nur Spitzname und Ergebnis, keine Kennung und keine IP-Adresse. Der Spitzname ist öffentlich in der Chronik auf puddlehold.com sichtbar; bitte keinen echten Namen verwenden. Rechtsgrundlage: Einwilligung durch das Eintragen (Art. 6 Abs. 1 lit. a DSGVO). Löschung auf Nachricht an contact@puddlehold.com.',
      ],
    },
    {
      h: '7. Google Play',
      p: [
        `Die App wird über Google Play vertrieben. Beim Kauf und bei der Installation verarbeitet Google Daten in eigener Verantwortung (z. B. Konto, Zahlungsdaten, Geräteinformationen). Wir erhalten daraus keine personenbezogenen Daten von dir. Hinweise findest du in der Datenschutzerklärung von Google: ${GOOGLE_PRIVACY}`,
      ],
    },
    {
      h: '8. Webversion und diese Seiten',
      p: [
        'Die Webversion und die Rechtsseiten werden über GitHub Pages (GitHub Inc., Microsoft, USA) ausgeliefert. Beim Aufruf verarbeitet der Hoster technisch notwendige Daten wie deine IP-Adresse in Server-Logs (Art. 6 Abs. 1 lit. f DSGVO, berechtigtes Interesse an einer sicheren Bereitstellung). Die App selbst lädt ihre Inhalte lokal und ruft diese Seiten nicht ab.',
      ],
    },
    {
      h: '9. Kinder',
      p: ['Die App richtet sich nicht gezielt an Kinder unter 16 Jahren. Wir erheben wissentlich keine Daten von Kindern. Im Mehrspielermodus gilt Abschnitt 4 unverändert; Eltern sollten ihn mit jüngeren Spielern besprechen.'],
    },
    {
      h: '10. Deine Rechte',
      p: [
        'Soweit wir personenbezogene Daten von dir verarbeiten, hast du das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch (Art. 21 DSGVO). Wende dich dafür an die oben genannte Adresse. Die anonymen Statistiken (Abschnitt 6) lassen sich keiner Person zuordnen; Anfragen können wir daher meist nur mit dem Hinweis beantworten, dass keine Daten vorliegen.',
        `Du hast das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren, insbesondere bei der für uns zuständigen: ${c.supervisoryAuthority}`,
      ],
    },
    {
      h: '11. Änderungen',
      p: ['Wir passen diese Erklärung an, wenn sich die App oder die Rechtslage ändert. Es gilt die jeweils aktuelle Fassung.'],
    },
  ] : [
    {
      h: '1. Controller',
      p: [
        `The controller within the meaning of the GDPR is:\n${(c.name ? address(c) : ['the operator of puddlehold.com (name and address: puddlehold.com/impressum.html)']).join('\n')}\n${contactLines(c, lang).join('\n')}`,
        `This policy covers the app "${c.appName}" (Android) and the web version. Version: ${formatDate(c.asOf, lang)}.`,
      ],
    },
    {
      h: '2. Summary',
      ul: [
        'No registration, no accounts, no ads, no in-app purchases, no analytics or tracking services.',
        'We run no game server of our own. We store no personal data about you; the web version only sends anonymous game statistics (section 6).',
        'In single-player mode of the web version, anonymous statistics are sent after a real match (section 6); the Android app sends nothing.',
        'An internet connection is only made in multiplayer mode (section 4) and for the anonymous statistics of the web version (section 6).',
      ],
    },
    {
      h: '3. Local storage on your device',
      p: [
        'The app keeps your sound, music and language settings in the local storage of the device (localStorage). This is not personal data. It never leaves your device and only restores your choice on the next start (section 25(2) no. 2 TDDDG). You delete it by clearing the app data or uninstalling the app.',
        'Game progress is not saved. Nothing is stored in the browser for the statistics (section 6).',
      ],
    },
    {
      h: '4. Multiplayer mode (1 vs 1)',
      p: [
        'A connection is only made after you tap "Create game" or "Join". The game uses WebRTC with the Trystero library. There is no game server; game data travels directly between the two players\' devices.',
        'Which data flows, and to whom:',
      ],
      ul: [
        `Signalling relays (Nostr): your device connects to five public relays to find the other player: ${NETWORK.relays.join(', ')}. They see your IP address, the time and a hash formed from the room code. The connection messages are encrypted with a key derived from the room code; this protects against casual reading but is not strong access control.`,
        `STUN servers: to find your public IP address for the direct connection, your device queries these servers: ${NETWORK.stun.map((s) => s.replace('stun:', '')).join(', ')} (Google and Cloudflare). They see your IP address and port number. No TURN server is used.`,
        'Other player: through the direct connection the other player receives your IP address and the game data (room code, hero choice, state of towers, enemies, lives and gold). There are no names, chat or account data.',
      ],
    },
    {
      h: '5. Purpose, legal basis and retention',
      p: [
        'The only purpose is to set up the multiplayer connection you asked for and to run the game. The legal basis is Art. 6(1)(b) GDPR (performance of the usage contract).',
        'We do not store or receive this data. The connection ends when you leave the game. The relays and STUN servers are operated by third parties outside our control; how long they keep data is up to their operators. The location of the relays is not known. Google and Cloudflare may process data in the USA or other third countries. If you do not want this, use single-player mode only.',
      ],
    },
    {
      h: '6. Puddlehold Chronicle (anonymous statistics, web version only)',
      p: [
        'At the end of a real match (60 seconds or more) the web version sends purely anonymous statistics to the "Puddlehold Chronik" service: game, mode, duration, result, kills, wave reached, chosen hero, difficulty. No names and no identifier are transmitted, and we store no IP address and nothing in the browser. Totals are shown on puddlehold.com. The service runs on Cloudflare (Workers/D1, Cloudflare Inc., USA, EU-US Data Privacy Framework); Cloudflare technically processes the IP address, we do not store it.',
        'While the web version is open it also reports about once a minute that a player is in the menu or in a match right now (live counter on puddlehold.com). For this the tab uses a random session number held only in memory; it is not stored in the browser and expires when the tab closes. Entries are deleted after a few minutes.',
        'The legal basis is our legitimate interest in anonymous counting (Art. 6(1)(f) GDPR). Retention: 24 months. The values cannot be traced back to you. Details: https://puddlehold.com/datenschutz.html#chronik',
        'High score list: if your result reaches the top ten, you may enter a nickname (3–10 characters) at the end. Only the nickname and the result are stored, no identifier and no IP address. The nickname is publicly visible in the Chronicle on puddlehold.com; please do not use your real name. Legal basis: consent by entering it (Art. 6(1)(a) GDPR). Removal on request to contact@puddlehold.com.',
      ],
    },
    {
      h: '7. Google Play',
      p: [
        `The app is distributed through Google Play. For purchase and installation Google processes data under its own responsibility (e.g. account, payment data, device information). We receive no personal data about you from this. See Google's privacy policy: ${GOOGLE_PRIVACY}`,
      ],
    },
    {
      h: '8. Web version and these pages',
      p: [
        'The web version and the legal pages are served through GitHub Pages (GitHub Inc., Microsoft, USA). When you open them, the host processes technically necessary data such as your IP address in server logs (Art. 6(1)(f) GDPR, legitimate interest in secure delivery). The app itself loads its content locally and does not fetch these pages.',
      ],
    },
    {
      h: '9. Children',
      p: ['The app is not directed at children under 16. We do not knowingly collect data from children. Section 4 applies unchanged in multiplayer mode; parents should discuss it with younger players.'],
    },
    {
      h: '10. Your rights',
      p: [
        'Where we process personal data about you, you have the right of access (Art. 15), rectification (Art. 16), erasure (Art. 17), restriction (Art. 18), data portability (Art. 20) and objection (Art. 21 GDPR). Contact us at the address above. The anonymous statistics (section 6) cannot be linked to any person, so we can usually only answer that no data exists.',
        `You have the right to lodge a complaint with a data protection supervisory authority, in particular the one competent for us: ${c.supervisoryAuthority}`,
      ],
    },
    {
      h: '11. Changes',
      p: ['We update this policy when the app or the law changes. The current version applies.'],
    },
  ];
  return { id: 'privacy', title: de ? 'Datenschutzerklärung' : 'Privacy policy', sections };
}

function terms(c: LegalConfig, lang: LegalLang): LegalDoc {
  const de = lang === 'de';
  const sections: LegalSection[] = de ? [
    { h: '1. Gegenstand', p: [`${c.appName} ist ein Spiel für Einzelspieler und Mehrspieler (1 gegen 1). Mit dem einmaligen Kauf über Google Play erhältst du das Recht, die App auf deinen Geräten für private Zwecke zu nutzen. Zusätzlich gelten die Nutzungsbedingungen von Google Play: ${GOOGLE_PLAY_TERMS}`] },
    { h: '2. Nutzung', ul: ['Du darfst die App nicht kopieren, weitergeben oder gewerblich nutzen, außer das Gesetz erlaubt es zwingend.', 'Im Mehrspielermodus spielst du fair: keine Störung der Verbindung anderer, keine Manipulation.'] },
    { h: '3. Mehrspieler', p: ['Der Mehrspielermodus nutzt Dienste Dritter (Relays, STUN-Server). Wir können nicht garantieren, dass eine Verbindung zustande kommt oder bestehen bleibt. Der Einzelspielermodus funktioniert ohne Internet.'] },
    { h: '4. Gewährleistung und Haftung', p: ['Es gelten die gesetzlichen Vorschriften. Rückerstattungen und Widerruf richten sich nach den Regeln von Google Play und deinen gesetzlichen Rechten.'] },
    { h: '5. Open-Source-Software', p: ['Die App enthält Open-Source-Komponenten. Ihre Lizenzen findest du unter „Lizenzen“.'] },
    { h: '6. Anwendbares Recht', p: ['Es gilt deutsches Recht. Zwingende Verbraucherschutzvorschriften deines Aufenthaltsstaats bleiben unberührt.'] },
  ] : [
    { h: '1. Subject', p: [`${c.appName} is a single-player and multiplayer (1 vs 1) game. With the one-time purchase through Google Play you receive the right to use the app on your devices for private purposes. The Google Play terms of service also apply: ${GOOGLE_PLAY_TERMS}`] },
    { h: '2. Use', ul: ['You may not copy, pass on or commercially use the app unless the law mandatorily allows it.', 'In multiplayer, play fair: no interference with other players\' connections, no manipulation.'] },
    { h: '3. Multiplayer', p: ['Multiplayer uses third-party services (relays, STUN servers). We cannot guarantee that a connection is established or stays up. Single-player works without internet.'] },
    { h: '4. Warranty and liability', p: ['The statutory provisions apply. Refunds and withdrawal follow the rules of Google Play and your statutory rights.'] },
    { h: '5. Open-source software', p: ['The app contains open-source components. Their licences are listed under "Licences".'] },
    { h: '6. Governing law', p: ['German law applies. Mandatory consumer protection rules of your country of residence remain unaffected.'] },
  ];
  return { id: 'terms', title: de ? 'Nutzungsbedingungen' : 'Terms of use', sections };
}

/** Builds one legal document; adds the draft notice while placeholders in the config are still open. */
export function legalDoc(id: LegalDocId, lang: LegalLang, cfg: LegalConfig = LEGAL): LegalDoc {
  const doc = id === 'imprint' ? imprint(cfg, lang) : id === 'privacy' ? privacy(cfg, lang) : terms(cfg, lang);
  if (openPlaceholders(cfg).length) doc.draft = DRAFT[lang];
  return doc;
}

/** Short privacy policy for the static web pages (no app/Google Play wording; section numbers 4 and 6 stay valid for cross references). */
function privacyWeb(c: LegalConfig, lang: LegalLang): LegalDoc {
  const de = lang === 'de';
  const base = privacy(c, lang).sections;
  const num = (h: string, n: number): string => h.replace(/^\d+\./, `${n}.`);
  const sections: LegalSection[] = [
    { ...base[0]!, p: [base[0]!.p![0]!, de ? `Diese Erklärung gilt für das Browserspiel „${c.appName}“. Stand: ${formatDate(c.asOf, lang)}.` : `This policy covers the browser game "${c.appName}". Version: ${formatDate(c.asOf, lang)}.`] },
    { h: base[1]!.h, ul: de ? [
      'Keine Registrierung, keine Konten, keine Werbung, keine Tracking-Dienste.',
      'Wir betreiben keinen eigenen Spielserver und speichern keine personenbezogenen Daten.',
      'Eine Verbindung ins Internet entsteht nur im Mehrspielermodus (Abschnitt 4) und für die anonyme Statistik nach einer Partie (Abschnitt 6).',
    ] : [
      'No registration, no accounts, no ads, no tracking services.',
      'We run no game server of our own and store no personal data.',
      'An internet connection is only made in multiplayer mode (section 4) and for the anonymous statistics after a match (section 6).',
    ] },
    { ...base[2]!, p: [
      de ? 'Das Spiel speichert Ton-, Musik- und Spracheinstellungen im lokalen Speicher deines Browsers (localStorage). Das sind keine personenbezogenen Daten; sie verlassen dein Gerät nicht (§ 25 Abs. 2 Nr. 2 TDDDG). Du löschst sie über die Websitedaten deines Browsers.'
        : 'The game keeps sound, music and language settings in your browser\'s local storage (localStorage). This is not personal data and never leaves your device (section 25(2) no. 2 TDDDG). You delete it via your browser\'s site data.',
      base[2]!.p![1]!,
    ] },
    base[3]!, base[4]!, base[5]!,
    { h: num(base[7]!.h, 7), p: [de
      ? 'Das Spiel und diese Seiten werden über GitHub Pages (GitHub Inc., Microsoft, USA) ausgeliefert. Beim Aufruf verarbeitet der Hoster technisch notwendige Daten wie deine IP-Adresse in Server-Logs (Art. 6 Abs. 1 lit. f DSGVO, berechtigtes Interesse an einer sicheren Bereitstellung).'
      : 'The game and these pages are served through GitHub Pages (GitHub Inc., Microsoft, USA). When you open them, the host processes technically necessary data such as your IP address in server logs (Art. 6(1)(f) GDPR, legitimate interest in secure delivery).'] },
    { ...base[8]!, h: num(base[8]!.h, 8), p: [base[8]!.p![0]!.replace(de ? 'Die App' : 'The app', de ? 'Das Spiel' : 'The game')] },
    { ...base[9]!, h: num(base[9]!.h, 9) },
    { ...base[10]!, h: num(base[10]!.h, 10), p: [de ? 'Wir passen diese Erklärung an, wenn sich das Spiel oder die Rechtslage ändert. Es gilt die jeweils aktuelle Fassung.' : 'We update this policy when the game or the law changes. The current version applies.'] },
  ];
  return { id: 'privacy', title: de ? 'Datenschutzerklärung' : 'Privacy policy', sections };
}

/** Same as legalDoc, but the privacy policy is the short web version (used for the static pages in public/legal). */
export function legalDocWeb(id: LegalDocId, lang: LegalLang, cfg: LegalConfig = LEGAL): LegalDoc {
  if (id !== 'privacy') return legalDoc(id, lang, cfg);
  const doc = privacyWeb(cfg, lang);
  if (openPlaceholders(cfg).length) doc.draft = DRAFT[lang];
  return doc;
}
