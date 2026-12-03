"use client";

import { ChevronDown, SunMoon } from "lucide-react";
import { useSyncExternalStore } from "react";

const storageKey = "fortylove.theme";
const themeChange = "fortylove:theme-change";

type ThemePreference = "system" | "light" | "dark";

function getPreference(): ThemePreference {
  const value = document.documentElement.dataset.theme;
  return value === "light" || value === "dark" ? value : "system";
}

function applyPreference(value: string | null) {
  if (value === "light" || value === "dark") document.documentElement.dataset.theme = value;
  else delete document.documentElement.dataset.theme;
}

function subscribe(onChange: () => void) {
  function syncFromStorage(event: StorageEvent) {
    if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) {
      return;
    }
    applyPreference(event.newValue);
    onChange();
  }

  window.addEventListener(themeChange, onChange);
  window.addEventListener("storage", syncFromStorage);
  return () => {
    window.removeEventListener(themeChange, onChange);
    window.removeEventListener("storage", syncFromStorage);
  };
}

function setPreference(value: string) {
  applyPreference(value);
  try {
    if (value === "system") localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, value);
  } catch {
    // Keep the current page usable when storage is unavailable.
  }
  window.dispatchEvent(new Event(themeChange));
}

const serverPreference = () => null;

export function ThemePicker() {
  const preference = useSyncExternalStore<ThemePreference | null>(
    subscribe,
    getPreference,
    serverPreference,
  );

  return (
    <label className="theme-picker">
      <SunMoon className="theme-picker-icon" aria-hidden="true" />
      <select
        aria-label="表示テーマ"
        disabled={preference === null}
        value={preference ?? "system"}
        onChange={(e) => setPreference(e.target.value)}
      >
        <option value="system">システム</option>
        <option value="light">ライト</option>
        <option value="dark">ダーク</option>
      </select>
      <ChevronDown className="theme-picker-chevron" aria-hidden="true" />
    </label>
  );
}
