// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildLayout } from './layout';
import { createLegalView } from './legalView';
import { version } from '../../package.json';

function setup() {
  const root = document.createElement('div');
  document.body.append(root);
  const refs = buildLayout(root);
  return { root, refs, view: createLegalView(refs) };
}
const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); };

describe('legal overlay', () => {
  it('is hidden at first; the web index links the shared pages of puddlehold.com, lists licences and the version', () => {
    const { refs, view } = setup();
    expect(refs.legal.hidden).toBe(true);
    view.open();
    expect(refs.legal.hidden).toBe(false);
    // the texts of the former Android app (Google Play, own privacy policy) are not offered on the web
    expect([...refs.legalBody.querySelectorAll('[data-l]')].map((b) => (b as HTMLElement).dataset.l)).toEqual(['licenses']);
    expect([...refs.legalBody.querySelectorAll('[data-href]')].map((b) => (b as HTMLElement).dataset.href)).toEqual([
      'https://puddlehold.com/impressum.html', 'https://puddlehold.com/datenschutz.html', 'https://puddlehold.com/chatregeln.html',
    ]);
    expect(refs.legalBody.textContent).toContain(`Version ${version}`);
    expect((refs.root.querySelector('.app') as HTMLElement & { inert: boolean }).inert).toBe(true);
  });

  it('opens a page, goes back one level per press and closes at the index', () => {
    const { refs, view } = setup();
    view.open();
    (refs.legalBody.querySelector('[data-l=licenses]') as HTMLElement).click();
    expect(refs.legalTitle.textContent).toBe('Lizenzen');
    expect(view.back()).toBe(true);
    view.open('privacy');
    expect(refs.legalTitle.textContent).toBe('Datenschutzerklärung');
    expect(refs.legalBody.querySelectorAll('h3').length).toBeGreaterThan(5);
    expect(view.back()).toBe(true);
    expect(refs.legalTitle.textContent).toBe('Rechtliches');
    expect(view.back()).toBe(true);
    expect(refs.legal.hidden).toBe(true);
    expect(view.back()).toBe(false);
    expect((refs.root.querySelector('.app') as HTMLElement & { inert: boolean }).inert).toBe(false);
  });

  it('back button and Escape work', () => {
    const { refs, view } = setup();
    view.open('terms');
    expect(refs.legalTitle.textContent).toBe('Nutzungsbedingungen');
    refs.legalBack.click();
    expect(refs.legalTitle.textContent).toBe('Rechtliches');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(view.isOpen()).toBe(false);
  });

  it('lists the licences with texts', async () => {
    const { refs, view } = setup();
    view.open('licenses');
    await until(() => !!refs.legalBody.querySelector('summary'));
    const names = [...refs.legalBody.querySelectorAll('summary')].map((s) => s.textContent);
    expect(names.some((n) => n!.startsWith('phaser '))).toBe(true);
    expect(names.some((n) => n!.startsWith('trystero '))).toBe(true);
    expect(refs.legalBody.querySelector('pre')!.textContent!.length).toBeGreaterThan(200);
  });
});
