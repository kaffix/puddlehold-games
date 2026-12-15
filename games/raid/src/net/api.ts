// Address of the Puddlehold Chronik worker, read from puddlehold.com/chronik.json like the other
// Puddlehold games. Off the puddlehold.com origin it is off, except on localhost with ?api=…
// (local worker for development).

const ORIGIN = "https://puddlehold.com";

let api: Promise<string | null> | null = null;

export function loadApi(): Promise<string | null> {
  api ??= find();
  return api;
}

async function find(): Promise<string | null> {
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    const dev = new URLSearchParams(location.search).get("api");
    return dev && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(dev) ? dev : null;
  }
  if (location.origin !== ORIGIN) return null;
  try {
    const r = await fetch("/chronik.json", { cache: "no-store" });
    const j = r.ok ? await r.json() : null;
    return typeof j?.api === "string" && j.api.startsWith("https://") ? (j.api as string).replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
}
