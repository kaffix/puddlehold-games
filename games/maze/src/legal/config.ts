/* Single source of all provider data used by the legal texts (imprint, privacy, terms).
   Replace every '[[...]]' placeholder before the Play release; `npm run check:legal` lists what is still open.
   Optional fields: set to null if they do not apply (the texts then omit them).
   Imported by Node scripts too: keep this file free of imports and TS-only syntax beyond types. */

export interface LegalConfig {
  appName: string;
  /** 'person' = natural person / sole trader, 'company' = legal entity or partnership. */
  entityType: string;
  /** Show the imprint (needed once the game is sold or monetised). Off: privacy policy names only name + email. */
  imprint: boolean;
  /** Full name of the sole trader or full company name incl. legal form suffix (e.g. "Muster GmbH"). */
  name: string | null;
  /** Only for entityType 'company', e.g. "GmbH"; null for a sole trader. */
  legalForm: string | null;
  /** Only for entityType 'company': authorised representatives (e.g. managing director); null for a sole trader. */
  representatives: string | null;
  /** Postal address; only required for the imprint. */
  street: string | null;
  zipCity: string | null;
  country: string | null;
  email: string;
  /** At least one of phone / contactUrl is required (second, direct way of contact). */
  phone: string | null;
  contactUrl: string | null;
  /** VAT ID per section 27a UStG; null if none (small business without VAT ID). */
  vatId: string | null;
  /** Commercial register court and number; null for sole traders without an entry. */
  register: string | null;
  /** Consumer dispute resolution (VSBG): 'none' = no statement, 'unwilling' = not willing/obliged, 'willing' = willing. */
  vsb: string;
  /** Name and address of the dispute resolution body; only used if vsb is 'willing'. */
  vsbBody: string | null;
  /** Competent data protection authority (depends on the federal state of the provider). */
  supervisoryAuthority: string;
  /** Date of the texts, ISO format YYYY-MM-DD. */
  asOf: string;
  /** Stable public URL of the privacy policy (entered in the Play Console). */
  privacyUrl: string;
  /** Public URL of the imprint page; null while the imprint is off. */
  imprintUrl: string | null;
}

export const LEGAL: LegalConfig = {
  appName: 'Puddlehold: Maze',
  entityType: 'person',
  // Same data as puddlehold.com: no imprint, no name and no address until the game earns money.
  imprint: false,
  name: null,
  legalForm: null,
  representatives: null,
  street: null,
  zipCity: null,
  country: null,
  email: 'contact@puddlehold.com',
  phone: null,
  contactUrl: null,
  vatId: null,
  register: null,
  vsb: 'none',
  vsbBody: null,
  supervisoryAuthority: 'Der Hessische Beauftragte für Datenschutz und Informationsfreiheit, Gustav-Stresemann-Ring 1, 65189 Wiesbaden',
  asOf: '2026-10-21',
  // The web build has no own legal pages; the shared privacy policy of puddlehold.com covers it.
  privacyUrl: 'https://puddlehold.com/datenschutz.html',
  imprintUrl: null,
};

/** Third parties contacted in multiplayer; verified against node_modules/trystero by legal.test.ts. */
export const NETWORK = {
  /** Nostr relays chosen by Trystero 0.26.0 for app id "irrgarten-wacht" (5 of 29 defaults, fixed per app id). */
  relays: [
    'wss://testr.nymble.world',
    'wss://nostrcity-club.fly.dev',
    'wss://0x-nostr-relay.fly.dev',
    'wss://relay.nostr.dev.br',
    'wss://relay.piazza.today',
  ],
  /** Default STUN servers of Trystero 0.26.0 (no TURN server is configured). */
  stun: [
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
    'stun:stun2.l.google.com:19302',
    'stun:stun.cloudflare.com:3478',
  ],
};

const OPEN = /\[\[[^\]]*\]\]/;

/** Lists every field that still holds a '[[...]]' placeholder or violates a consistency rule. */
export function openPlaceholders(cfg: LegalConfig = LEGAL): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(cfg)) if (typeof v === 'string' && OPEN.test(v)) out.push(`${k}: ${v}`);
  if (out.length) return out;
  if (cfg.entityType !== 'person' && cfg.entityType !== 'company') out.push('entityType: muss "person" oder "company" sein');
  if (cfg.entityType === 'company' && (!cfg.legalForm || !cfg.representatives)) out.push('legalForm/representatives: bei company erforderlich');
  if (cfg.imprint && !cfg.name) out.push('name: für das Impressum erforderlich');
  if (cfg.imprint && (!cfg.street || !cfg.zipCity || !cfg.country)) out.push('street/zipCity/country: für das Impressum erforderlich');
  if (cfg.imprint && !cfg.phone && !cfg.contactUrl) out.push('phone/contactUrl: mindestens ein zweiter Kontaktweg erforderlich');
  if (!['none', 'unwilling', 'willing'].includes(cfg.vsb)) out.push('vsb: none, unwilling oder willing');
  if (cfg.vsb === 'willing' && !cfg.vsbBody) out.push('vsbBody: bei willing erforderlich');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cfg.asOf)) out.push('asOf: Format JJJJ-MM-TT');
  return out;
}
