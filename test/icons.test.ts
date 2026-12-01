import { describe, expect, it } from "vitest";
import headers from "../public/_headers?raw";
import manifestText from "../public/manifest.webmanifest?raw";
import league from "../public/league.html?raw";
import team from "../public/team.html?raw";
import players from "../public/players.html?raw";
import feedback from "../public/feedback.html?raw";
import notFound from "../public/404.html?raw";
import faviconIco from "../public/favicon.ico?url";
import faviconSvg from "../public/favicon.svg?url";
import appleTouchIcon from "../public/apple-touch-icon.png?url";
import icon192 from "../public/icon-192.png?url";
import icon512 from "../public/icon-512.png?url";
import maskable192 from "../public/icon-maskable-192.png?url";
import maskable512 from "../public/icon-maskable-512.png?url";

const shipped: Record<string, string> = {
  "/favicon.ico": faviconIco,
  "/favicon.svg": faviconSvg,
  "/apple-touch-icon.png": appleTouchIcon,
  "/icon-192.png": icon192,
  "/icon-512.png": icon512,
  "/icon-maskable-192.png": maskable192,
  "/icon-maskable-512.png": maskable512,
};

type Icon = { src: string; sizes: string; type: string; purpose: string };
const manifest = JSON.parse(manifestText) as {
  name: string;
  short_name: string;
  start_url: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: Icon[];
};

describe("public/manifest.webmanifest", () => {
  it("names the app and starts at /league", () => {
    expect(manifest.name).toBe("柔道試合アプリ");
    expect(manifest.short_name).toBe("柔道試合");
    expect(manifest.start_url).toBe("/league");
    expect(manifest.display).toBe("browser");
    expect(manifest.theme_color).toBe("#1f3c88");
    expect(manifest.background_color).toBe("#ffffff");
  });

  it("lists 192 and 512 PNG icons for any and maskable that exist in public/", () => {
    for (const purpose of ["any", "maskable"]) {
      const sizes = manifest.icons.filter((i) => i.purpose === purpose).map((i) => i.sizes);
      expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    }
    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      expect(shipped[icon.src]).toBeTruthy();
    }
  });
});

describe("icon links in HTML", () => {
  it.each([
    ["league.html", league],
    ["team.html", team],
    ["players.html", players],
    ["feedback.html", feedback],
    ["404.html", notFound],
  ])("%s links the favicon, apple-touch-icon and manifest", (_, html) => {
    expect(html).toContain('<link rel="icon" href="/favicon.ico" sizes="32x32">');
    expect(html).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest">');
    expect(html).toContain('<meta name="theme-color" content="#1f3c88">');
  });
});

describe("public/_headers", () => {
  it("sets exactly the expected Content-Security-Policy", () => {
    const csp = headers
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.startsWith("Content-Security-Policy:"))
      ?.slice("Content-Security-Policy:".length)
      .trim();
    expect(csp).toBe(
      "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; manifest-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    );
  });
});
