/**
 * Injects the theme stylesheet (theme.css + sketch.css + ui.css) into a document, once.
 *
 * The package ships no separate CSS file to import: `createRenderer` calls `injectTheme` so the
 * renderer works with zero setup. The <style> tag is marked with a data attribute; later calls
 * (a second renderer on the page) find it and do nothing. The hand-drawn webfont is a <link>
 * the host can point elsewhere, or turn off with `fontUrl: null` (then the CSS fallbacks apply).
 */
import sketchCss from "./sketch.css?raw";
import themeCss from "./theme.css?raw";
import uiCss from "./ui.css?raw";

/** The whole stylesheet: base theme, then the sketch and UI component styles. */
const css = [themeCss, sketchCss, uiCss].join("\n");

/** The default hand-drawn font: Patrick Hand from Google Fonts. */
export const DEFAULT_FONT_URL =
  "https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap";

const STYLE_ATTR = "data-openui-three-theme";
const FONT_ATTR = "data-openui-three-font";

/** Add the theme <style> (and font <link>) to `doc` unless already present. */
export function injectTheme(doc: Document, options: { fontUrl?: string | null } = {}): void {
  const head = doc.head ?? doc.documentElement;
  if (!doc.querySelector(`style[${STYLE_ATTR}]`)) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, "");
    style.textContent = css;
    // First in <head>, so the host's own stylesheets override it.
    head.insertBefore(style, head.firstChild);
  }
  const fontUrl = options.fontUrl === undefined ? DEFAULT_FONT_URL : options.fontUrl;
  if (fontUrl && !doc.querySelector(`link[${FONT_ATTR}]`)) {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = fontUrl;
    link.setAttribute(FONT_ATTR, "");
    head.appendChild(link);
  }
}
