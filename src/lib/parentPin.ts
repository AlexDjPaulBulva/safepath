export const PARENT_PIN_STORAGE_KEY = 'safepath_parent_pin';
export const DEFAULT_PARENT_PIN = '1234';

/**
 * Vrátí 4místný rodičovský PIN uložený v localStorage (výchozí 1234).
 */
export function getStoredParentPin(): string {
  if (typeof window === 'undefined') return DEFAULT_PARENT_PIN;
  try {
    const raw = window.localStorage.getItem(PARENT_PIN_STORAGE_KEY);
    if (raw && /^\d{4}$/.test(raw)) {
      return raw;
    }
  } catch {
    // Fallback na výchozí PIN při blokovaném úložišti
  }
  return DEFAULT_PARENT_PIN;
}

/**
 * Uloží nový 4místný číselný rodičovský PIN do localStorage.
 */
export function setStoredParentPin(pin: string): boolean {
  if (!/^\d{4}$/.test(pin)) return false;
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(PARENT_PIN_STORAGE_KEY, pin);
    return true;
  } catch {
    return false;
  }
}

export function verifyParentPin(candidate: string): boolean {
  return candidate === getStoredParentPin();
}
