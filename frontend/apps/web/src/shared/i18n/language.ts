export type ApiLanguage = "ar" | "en" | "fr";

const STORAGE_KEY = "manarat-quran.language";
const SUPPORTED: ApiLanguage[] = ["ar", "en", "fr"];

export function getPreferredApiLanguage(): ApiLanguage {
  const stored = localStorage.getItem(STORAGE_KEY)?.toLowerCase();
  if (stored && SUPPORTED.includes(stored as ApiLanguage)) {
    return stored as ApiLanguage;
  }

  const documentLanguage = document.documentElement.lang?.split("-")[0]?.toLowerCase();
  if (documentLanguage && SUPPORTED.includes(documentLanguage as ApiLanguage)) {
    return documentLanguage as ApiLanguage;
  }

  const browserLanguage = navigator.language?.split("-")[0]?.toLowerCase();
  if (browserLanguage && SUPPORTED.includes(browserLanguage as ApiLanguage)) {
    return browserLanguage as ApiLanguage;
  }

  return "ar";
}

export function setPreferredApiLanguage(language: ApiLanguage): void {
  localStorage.setItem(STORAGE_KEY, language);
  document.documentElement.lang = language;
}