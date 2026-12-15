// Turns the wrangler JSON of new chat reports into the body of a GitHub issue (Markdown).
// Used by .github/workflows/chat-reports.yml; prints nothing when there is nothing new.
// The issue holds counts only, never names or texts: issues and their e-mails outlive the
// 30 days the privacy policy promises. The lines themselves are read in the D1 console.
// node scripts/report-digest.js < rows.json > digest.md
import { readFileSync } from 'node:fs';

const REASON = { insult: 'Beleidigung', threat: 'Drohung oder Hetze', spam: 'Spam oder Werbung', other: 'Sonstiges' };
const safe = (s) => String(s ?? '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || '?';

export function digest(rows) {
  if (!rows.length) return '';
  const when = (s) => new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const count = (key) => {
    const m = new Map();
    for (const r of rows) m.set(key(r), (m.get(key(r)) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const ts = rows.map((r) => Number(r.ts) || 0);
  const hidden = new Set(rows.filter((r) => r.hidden && r.line_id).map((r) => r.line_id)).size;
  const threats = rows.filter((r) => r.reason === 'threat').length;
  return [
    `${rows.length} neue Meldung(en) im Chat zwischen ${when(Math.min(...ts))} und ${when(Math.max(...ts))} UTC.`,
    '',
    '| Grund | Anzahl |',
    '| --- | --- |',
    ...count((r) => REASON[r.reason] || safe(r.reason)).map(([k, n]) => `| ${k} | ${n} |`),
    '',
    '| Spiel / Kanal | Anzahl |',
    '| --- | --- |',
    ...count((r) => `${safe(r.game)}${r.ch === 'game' ? ' (im Spiel)' : ` / ${safe(r.ch)}`}`).map(([k, n]) => `| ${k} | ${n} |`),
    '',
    `Nach drei Meldungen für alle gelöscht: ${hidden} Lobby-Zeile(n).`,
    ...(threats ? ['', `**Achtung: ${threats} Meldung(en) wegen Drohung oder Hetze. Bitte heute ansehen; bei Gefahr für Leib und Leben die Polizei informieren (Art. 18 DSA).**`] : []),
    '',
    'Name und Text stehen absichtlich nicht hier, damit sie nicht länger als 30 Tage gespeichert bleiben.',
    'Ansehen in der Cloudflare-D1-Konsole: `SELECT id, ts, game, ch, line_id, name, text, reason, hidden FROM reports ORDER BY id DESC`.',
    'Klar Rechtswidriges entfernen: `DELETE FROM chat WHERE id = <line_id>`. Dieses Issue danach schließen.',
  ].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = JSON.parse(readFileSync(0, 'utf8'));
  const rows = (Array.isArray(out) ? out : [out]).flatMap((r) => r.results || []);
  process.stdout.write(digest(rows));
}
