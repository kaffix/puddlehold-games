// Tiny DOM helpers for the interface.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> & { class?: string; style?: string };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      } else if (k === "class") el.className = String(v);
      else if (k === "style") el.setAttribute("style", String(v));
      else if (k in el && typeof v !== "string") (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el: HTMLElement) {
  while (el.firstChild) el.firstChild.remove();
}

export function img(src: string, cls = ""): HTMLImageElement {
  const i = document.createElement("img");
  i.src = src;
  i.alt = "";
  i.draggable = false;
  if (cls) i.className = cls;
  return i;
}

export function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function fmtDate(t: number): string {
  const d = new Date(t);
  return d.toLocaleString(document.documentElement.lang === "en" ? "en-GB" : "de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** A modal confirm built into the page (the viewer may block window.confirm). */
export function confirmBox(root: HTMLElement, text: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    const box = h("div", { class: "screen dim", style: "z-index:50" },
      h("div", { class: "panel stack overlay-card" },
        h("div", null, text),
        h("div", { class: "row" },
          h("button", { class: "btn danger", onclick: () => { box.remove(); resolve(true); } }, yes),
          h("button", { class: "btn", onclick: () => { box.remove(); resolve(false); } }, no),
        ),
      ),
    );
    root.append(box);
  });
}
