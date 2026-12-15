import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NETWORK, openPlaceholders, type LegalConfig, LEGAL } from './config.ts';
import { ALL_DOC_IDS as DOC_IDS, docIds, formatDate, legalDoc, type LegalDoc, type LegalLang } from './content.ts';
import licenses from './licenses.json';

const filled: LegalConfig = {
  ...LEGAL,
  entityType: 'person', imprint: true, name: 'Max Muster', legalForm: null, representatives: null,
  street: 'Musterweg 1', zipCity: '12345 Musterstadt', country: 'Deutschland', email: 'mail@example.org', phone: null, contactUrl: 'https://example.org/kontakt',
  vatId: null, register: null, vsb: 'none', vsbBody: null, supervisoryAuthority: 'Musterbehörde', asOf: '2026-10-16',
};
const flat = (d: LegalDoc): string => d.sections.map((s) => [s.h, ...(s.p ?? []), ...(s.ul ?? [])].join('\n')).join('\n');

describe('legal config', () => {
  it('lists open placeholders and accepts a filled config', () => {
    expect(openPlaceholders(LEGAL).every((x) => typeof x === 'string')).toBe(true);
    expect(openPlaceholders(filled)).toEqual([]);
  });
  it('enforces the consistency rules', () => {
    expect(openPlaceholders({ ...filled, contactUrl: null })).toHaveLength(1);
    expect(openPlaceholders({ ...filled, entityType: 'company' })[0]).toContain('legalForm');
    expect(openPlaceholders({ ...filled, vsb: 'willing' })[0]).toContain('vsbBody');
    expect(openPlaceholders({ ...filled, asOf: '16.10.2026' })[0]).toContain('asOf');
  });
});

describe('legal content', () => {
  it('has the same structure in German and English', () => {
    for (const id of DOC_IDS) {
      const de = legalDoc(id, 'de', filled), en = legalDoc(id, 'en', filled);
      expect(en.sections.length, id).toBe(de.sections.length);
      expect(en.sections.map((s) => [s.p?.length ?? 0, s.ul?.length ?? 0])).toEqual(de.sections.map((s) => [s.p?.length ?? 0, s.ul?.length ?? 0]));
    }
  });
  it('shows the draft notice only while placeholders are open', () => {
    const open = { ...filled, phone: null, contactUrl: null };
    expect(legalDoc('privacy', 'de', open).draft).toContain('Entwurf');
    expect(legalDoc('privacy', 'en', open).draft).toContain('Draft');
    for (const id of DOC_IDS) for (const l of ['de', 'en'] as LegalLang[]) {
      const d = legalDoc(id, l, filled);
      expect(d.draft).toBeUndefined();
      expect(flat(d)).not.toMatch(/\[\[|null|undefined/);
    }
  });
  it('fills the provider data and omits optional fields that are null', () => {
    const imp = flat(legalDoc('imprint', 'de', filled));
    expect(imp).toContain('Max Muster\nMusterweg 1\n12345 Musterstadt\nDeutschland');
    expect(imp).toContain('Kontaktformular: https://example.org/kontakt');
    expect(imp).not.toMatch(/Telefon|Umsatzsteuer|Registereintrag|Verbraucherstreitbeilegung/);
    const full = flat(legalDoc('imprint', 'en', { ...filled, entityType: 'company', legalForm: 'GmbH', representatives: 'Anna Beispiel', phone: '+49 1', vatId: 'DE123', register: 'AG X HRB 1', vsb: 'unwilling' }));
    for (const x of ['GmbH', 'Anna Beispiel', 'Phone: +49 1', 'DE123', 'AG X HRB 1', 'neither willing nor obliged']) expect(full).toContain(x);
    expect(flat(legalDoc('imprint', 'de', { ...filled, vsb: 'willing', vsbBody: 'Stelle Y' }))).toContain('Stelle Y');
  });
  it('names every relay and STUN server in the privacy policy', () => {
    for (const l of ['de', 'en'] as LegalLang[]) {
      const txt = flat(legalDoc('privacy', l, filled));
      for (const r of NETWORK.relays) expect(txt, r).toContain(r);
      for (const s of NETWORK.stun) expect(txt, s).toContain(s.replace('stun:', ''));
      expect(txt).toContain('Art. 6');
      expect(txt).toContain('Musterbehörde');
    }
  });
  it('without imprint: no imprint page, privacy names only name and email', () => {
    const off: LegalConfig = { ...filled, imprint: false, street: null, zipCity: null, country: null, phone: null, contactUrl: null };
    expect(openPlaceholders(off)).toEqual([]);
    expect(docIds(off)).toEqual(['privacy', 'terms']);
    expect(docIds(filled)).toEqual(['imprint', 'privacy', 'terms']);
    const txt = flat(legalDoc('privacy', 'de', off));
    expect(txt).toContain('Max Muster\nE-Mail: mail@example.org');
    expect(txt).not.toMatch(/Musterweg|Telefon|null/);
    expect(openPlaceholders({ ...filled, street: null })[0]).toContain('street');
    const anon = flat(legalDoc('privacy', 'de', { ...off, name: null }));
    expect(anon).toContain('E-Mail: mail@example.org');
    expect(anon).not.toContain('Max Muster');
    expect(openPlaceholders({ ...off, name: null })).toEqual([]);
    expect(openPlaceholders({ ...filled, name: null })[0]).toContain('name');
  });
  it('formats dates', () => {
    expect(formatDate('2026-10-16', 'de')).toBe('16.10.2026');
    expect(formatDate('2026-10-16', 'en')).toBe('2026-10-16');
  });
});

describe('third parties named in the texts match Trystero', () => {
  it('uses exactly the relays Trystero connects to for our app id, and its default STUN servers', async () => {
    const urls: string[] = [];
    const g = globalThis as unknown as { WebSocket: unknown };
    const prev = g.WebSocket;
    g.WebSocket = class { readyState = 0; constructor(u: string) { urls.push(u); } addEventListener() {} removeEventListener() {} send() {} close() {} };
    try {
      const { joinRoom } = await import('@trystero-p2p/nostr');
      const room = joinRoom({ appId: 'irrgarten-wacht' }, 'irrgarten-wacht-ABCD');
      await new Promise((r) => setTimeout(r, 50));
      await room.leave();
    } finally { g.WebSocket = prev; }
    expect([...new Set(urls)].sort()).toEqual([...NETWORK.relays].sort());
    const src = readFileSync('node_modules/@trystero-p2p/core/dist/peer.mjs', 'utf8');
    expect(src, 'ICE server definition changed in Trystero').toContain(
      'defaultIceServers = [...alloc(3, (_, i) => `stun:stun${i || ""}.l.google.com:19302`), "stun:stun.cloudflare.com:3478"]');
    expect(NETWORK.stun).toEqual(['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302', 'stun:stun.cloudflare.com:3478']);
    expect(src).not.toMatch(/turns?:/);
  });
});

describe('licenses.json', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; dependencies: Record<string, string> };
  it('covers every direct runtime dependency with its installed version (run npm run gen:licenses otherwise)', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version: string }> };
    for (const name of Object.keys(pkg.dependencies)) {
      const e = licenses.find((l) => l.name === name);
      expect(e, name).toBeTruthy();
      expect(e!.version, name).toBe(lock.packages['node_modules/' + name]!.version);
    }
    for (const l of licenses) {
      expect(l.license, l.name).not.toBe('UNKNOWN');
      expect(l.copyright, l.name).toMatch(/copyright/i);
      expect(l.text.length, l.name).toBeGreaterThan(200);
    }
  });
});

describe('web privacy page text', () => {
  it('has no app or Google Play wording and keeps the cross-referenced sections', async () => {
    const { legalDocWeb } = await import('./content.ts');
    for (const l of ['de', 'en'] as LegalLang[]) {
      const d = legalDocWeb('privacy', l);
      const txt = flat(d);
      expect(txt).not.toMatch(/Android|Google Play|In-App|Irrgarten|Feudal|Hero Siege/i);
      expect(txt).toContain('contact@puddlehold.com');
      expect(d.sections.map((s) => s.h.split('.')[0])).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
      expect(d.sections[3]!.h).toMatch(/^4\./);
      expect(d.sections[5]!.h).toMatch(/^6\./);
    }
  });
});
