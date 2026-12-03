// Runtime UI translation: English text in the DOM is swapped for the chosen language using an
// exact-match dictionary, so screens don't need to wrap every string. Data areas are marked with
// data-no-translate so names, references and free text entered by users are never altered.
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import dict from "./i18n-dict.json";

export type Lang = "en" | "ar";
const AR = dict as Record<string, string>;
const STORAGE_KEY = "radreg-lang";

// Text with numbers or codes inside: translated by pattern, keeping the variable part.
const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Category (\d)$/, (m) => `الفئة ${m[1]}`],
  [/^Cat (\d)$/, (m) => `فئة ${m[1]}`],
  [/^Security level ([ABC])$/, (m) => `مستوى الأمن ${m[1]}`],
  [/^Category ([AB])$/, (m) => `الفئة ${m[1]}`],
  [/^Effective dose (\d{4})$/, (m) => `الجرعة الفعالة ${m[1]}`],
  [/^(\d+) users$/, (m) => `${m[1]} مستخدمين`],
  [/^Good day, (.+)$/, (m) => `مرحباً، ${m[1]}`],
  [/^Regulatory overview for (.+)$/, (m) => `نظرة رقابية عامة ليوم ${m[1]}`],
  [/^Alerts \((\d+)\)$/, (m) => `التنبيهات (${m[1]})`],
  [/^Findings \((\d+)\)$/, (m) => `الملاحظات (${m[1]})`],
  [/^Sources covered \((\d+)\)$/, (m) => `المصادر المشمولة (${m[1]})`],
];

export function currentLang(): Lang {
  return (localStorage.getItem(STORAGE_KEY) as Lang) === "ar" ? "ar" : "en";
}
export const dateLocale = () => (currentLang() === "ar" ? "ar-u-nu-latn" : undefined);

function translate(text: string): string | null {
  const key = text.trim().replace(/\s+/g, " ");
  if (!key) return null;
  const hit = AR[key];
  if (hit) return text.replace(text.trim(), hit);
  for (const [re, fn] of PATTERNS) {
    const m = key.match(re);
    if (m) return text.replace(text.trim(), fn(m));
  }
  return null;
}

const ATTRS = ["placeholder", "title", "aria-label"] as const;
const originals = new WeakMap<Node, string>();
const attrOriginals = new WeakMap<Element, Record<string, string>>();
const skip = (n: Node | null): boolean => {
  const el = n instanceof Element ? n : n?.parentElement;
  return !!el?.closest("[data-no-translate],script,style,code,textarea,input");
};

function applyText(node: Text, lang: Lang) {
  if (skip(node)) return;
  const current = node.data;
  let original = originals.get(node);
  // React replaced the text since we last touched it: that new text is the English source.
  if (original === undefined || (current !== original && current !== translate(original))) {
    original = current;
    originals.set(node, original);
  }
  const next = lang === "ar" ? translate(original) ?? original : original;
  if (next !== current) node.data = next;
}

function applyAttrs(el: Element, lang: Lang) {
  if (skip(el)) {
    if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") return;
  }
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v == null) continue;
    const store = attrOriginals.get(el) ?? {};
    if (store[a] === undefined || (v !== store[a] && v !== translate(store[a]))) store[a] = v;
    attrOriginals.set(el, store);
    const next = lang === "ar" ? translate(store[a]) ?? store[a] : store[a];
    if (next !== v) el.setAttribute(a, next);
  }
}

function applyTree(root: Node, lang: Lang) {
  if (root.nodeType === Node.TEXT_NODE) return applyText(root as Text, lang);
  if (!(root instanceof Element)) return;
  applyAttrs(root, lang);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) applyText(n as Text, lang);
    else applyAttrs(n as Element, lang);
  }
}

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: "en", setLang: () => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(currentLang);
  const setLang = (l: Lang) => {
    localStorage.setItem(STORAGE_KEY, l);
    setLangState(l);
  };

  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    applyTree(document.body, lang);
  }, [lang]);

  useEffect(() => {
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "characterData") applyText(r.target as Text, lang);
        else if (r.type === "attributes") applyAttrs(r.target as Element, lang);
        else r.addedNodes.forEach((n) => applyTree(n, lang));
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    return () => obs.disconnect();
  }, [lang]);

  // key forces date/number formatting (which reads the locale at render time) to refresh.
  return <Ctx.Provider value={{ lang, setLang }}><div key={lang} className="contents">{children}</div></Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);

export function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <button data-no-translate type="button" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className={`text-xs underline-offset-2 hover:underline ${className}`}>
      {lang === "ar" ? "English" : "العربية"}
    </button>
  );
}
