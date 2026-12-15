// Android shell hooks (Capacitor). Loaded only in the app build (`--mode app`).
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

interface Menu { showMenu(): void; session(): unknown }

/** Hardware back: running game -> menu, menu sub-screen -> menu home, menu home -> leave the app. */
export function setupNative(ui: Menu, menuEl: HTMLElement, homeEl: HTMLElement): void {
  if (!Capacitor.isNativePlatform()) return;
  void App.addListener('backButton', () => {
    if (ui.session()) return; // an active match is left via its own button, not by accident
    if (menuEl.hidden || homeEl.hidden) ui.showMenu();
    else void App.exitApp();
  });
}
