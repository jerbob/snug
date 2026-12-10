// Cloudflare Turnstile: proves to the Worker that a person in a browser asks for a BGG import.
// The site key is public. In development, Cloudflare's test key passes every check without showing anything.
const SITE_KEY = import.meta.env.DEV
  ? "1x00000000000000000000AA"
  : "0x4AAAAAAGlGAwAuhEITjZh4";

interface Turnstile {
  render(
    el: HTMLElement,
    o: {
      sitekey: string;
      appearance: "interaction-only";
      callback(token: string): void;
      "error-callback"(): void;
    },
  ): string;
  remove(id: string): void;
}

// The script loads once, on the first BGG import.
let api: Promise<Turnstile> | null = null;
const load = () =>
  (api ??= new Promise<Turnstile>((ok, fail) => {
    const s = document.createElement("script");
    s.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () =>
      ok((window as unknown as { turnstile: Turnstile }).turnstile);
    s.onerror = () => {
      api = null;
      fail(
        new Error("Could not load the check that you are a person. Try again."),
      );
    };
    document.head.append(s);
  }));

/**
 * A new token for one request. Usually nothing shows. If Cloudflare is unsure, a small check box appears in `box`.
 * Each token works once, so each import asks for a new one.
 */
export async function humanToken(box: HTMLElement): Promise<string> {
  const t = await load();
  return new Promise((ok, fail) => {
    const id = t.render(box, {
      sitekey: SITE_KEY,
      appearance: "interaction-only",
      callback: (token) => {
        ok(token);
        setTimeout(() => t.remove(id));
      },
      "error-callback": () => {
        fail(new Error("The check that you are a person failed. Try again."));
        setTimeout(() => t.remove(id));
      },
    });
  });
}
