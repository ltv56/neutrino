const KEY = 'neutrino:toast-after-reload';

export function saveToastForReload(message: string): void {
  sessionStorage.setItem(KEY, message);
}

export function takeSavedToast(): string | null {
  const message = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return message;
}
