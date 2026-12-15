/* Legal overlay: index and the pages behind it, the licence list is loaded on demand (own chunk).
   Web build (puddlehold.com): imprint, privacy policy and chat rules are the shared pages of puddlehold.com,
   opened in a new tab; the texts of the former Android app (legal/content.ts) are not shown there.
   App build: the texts from legal/content.ts as plain text, no links (a link would leave the app WebView). */
import { version } from '../../package.json';
import { DOC_IDS, legalDoc, type LegalDoc, type LegalDocId } from '../legal/content.ts';
import { getLang, t } from './i18n';
import type { UIRefs } from './layout';

const HUB = 'https://puddlehold.com/';
const HUB_LINKS = [['legal.imprint', `${HUB}impressum.html`], ['legal.privacy', `${HUB}datenschutz.html`], ['legal.chatRules', `${HUB}chatregeln.html`]] as const;
const APP = import.meta.env.MODE === 'app';

export type LegalPage = 'index' | LegalDocId | 'licenses';
export interface LegalView {
  open(page?: LegalPage): void;
  /** One level back (page -> index -> closed). Returns false if the overlay was not open. */
  back(): boolean;
  isOpen(): boolean;
  destroy(): void;
}

interface LicenseEntry { name: string; version: string; license: string; copyright: string; text: string; direct: boolean }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function renderDoc(doc: LegalDoc): Node[] {
  const out: Node[] = [];
  if (doc.draft) out.push(el('p', 'lg-draft', doc.draft));
  for (const s of doc.sections) {
    const sec = el('section', 'lg-sec');
    sec.append(el('h3', '', s.h));
    for (const p of s.p ?? []) sec.append(el('p', '', p));
    if (s.ul) { const ul = el('ul'); for (const li of s.ul) ul.append(el('li', '', li)); sec.append(ul); }
    out.push(sec);
  }
  return out;
}

function renderLicenses(list: LicenseEntry[]): Node[] {
  const out: Node[] = [el('p', 'lg-intro', t('legal.licensesIntro'))];
  for (const l of list) {
    const d = el('details', 'lg-lic');
    d.append(el('summary', '', `${l.name} ${l.version} · ${l.license}`), el('p', 'lg-copy', l.copyright), el('pre', '', l.text));
    out.push(d);
  }
  return out;
}

export function createLegalView(refs: UIRefs): LegalView {
  const { legal, legalBack, legalTitle, legalBody } = refs;
  const app = refs.root.querySelector<HTMLElement>('.app');
  let page: LegalPage = 'index';
  let opener: HTMLElement | null = null;
  let token = 0;
  const open = (): boolean => !legal.hidden;

  function setInert(v: boolean): void {
    if (app) (app as HTMLElement & { inert: boolean }).inert = v;
  }
  function show(p: LegalPage): void {
    page = p;
    const my = ++token;
    const lang = getLang();
    legalBody.replaceChildren();
    legalBody.scrollTop = 0;
    if (p === 'index') {
      legalTitle.textContent = t('legal.menu');
      const list = el('div', 'lg-index');
      if (!APP) {
        for (const [key, href] of HUB_LINKS) {
          const b = el('button', 'lg-item', `${t(key)} ↗`);
          b.type = 'button'; b.dataset.href = href;
          b.addEventListener('click', () => window.open(href, '_blank', 'noopener'));
          list.append(b);
        }
      }
      for (const id of [...(APP ? DOC_IDS : []), 'licenses'] as const) {
        const label = t(`legal.${id}`);
        const b = el('button', 'lg-item', label);
        b.type = 'button'; b.dataset.l = id;
        list.append(b);
      }
      legalBody.append(list, el('p', 'lg-version', t('legal.version', { v: version })));
    } else if (p === 'licenses') {
      legalTitle.textContent = t('legal.licenses');
      legalBody.append(el('p', 'lg-intro', t('legal.loading')));
      import('../legal/licenses.json').then((m) => {
        if (my === token) legalBody.replaceChildren(...renderLicenses(m.default as LicenseEntry[]));
      }, () => {
        if (my === token) legalBody.replaceChildren(el('p', 'lg-intro', t('legal.error')));
      });
    } else {
      const doc = legalDoc(p, lang);
      legalTitle.textContent = doc.title;
      legalBody.append(...renderDoc(doc));
    }
  }
  function close(): void {
    token++;
    legal.hidden = true;
    setInert(false);
    legalBody.replaceChildren();
    opener?.focus?.({ preventScroll: true });
    opener = null;
  }
  function back(): boolean {
    if (!open()) return false;
    if (page === 'index') close(); else show('index');
    return true;
  }
  const onBack = (): void => { back(); };
  const onBody = (e: Event): void => {
    const b = (e.target as Element).closest<HTMLElement>('[data-l]');
    if (b) show(b.dataset.l as LegalPage);
  };
  // defaultPrevented tells later Esc handlers (game menu chain) that this press is used up.
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' && open()) { e.preventDefault(); back(); } };
  legalBack.addEventListener('click', onBack);
  legalBody.addEventListener('click', onBody);
  document.addEventListener('keydown', onKey);

  return {
    open(p = 'index') {
      if (!open()) opener = document.activeElement as HTMLElement | null;
      legal.hidden = false;
      setInert(true);
      show(p);
      legalBack.focus({ preventScroll: true });
    },
    back,
    isOpen: open,
    destroy() {
      legalBack.removeEventListener('click', onBack);
      legalBody.removeEventListener('click', onBody);
      document.removeEventListener('keydown', onKey);
      if (open()) close();
    },
  };
}
