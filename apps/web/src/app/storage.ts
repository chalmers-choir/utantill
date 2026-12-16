// Browsers can throw even when accessing the localStorage property.
export function readSetting(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSetting(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function storedDelay(value: string | null) {
  const delay = Number(value);
  return value?.trim() && Number.isInteger(delay) && delay >= 0 && delay <= 600 ? delay : 100;
}
