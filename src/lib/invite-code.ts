/** Opens the app if it's installed, otherwise the page in website/. */
export const inviteLink = (code: string) => `https://tacetplans.com/join/${code}`;

/** Accepts a whole invite link or just the code, with any spacing or case. */
export function parseInvite(text: string): string {
  const lastPart = text.trim().split('/').filter(Boolean).pop() ?? '';
  return lastPart
    .split(/[?#]/)[0]
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}
