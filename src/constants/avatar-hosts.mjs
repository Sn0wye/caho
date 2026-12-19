// @ts-check

// Where the sign-in providers serve avatars from (GitHub's avatar_url and
// Google's picture). Players' browsers load each other's avatars, so an avatar
// on any other server would hand that server every player's IP. The CSP in
// next.config.mjs blocks other image hosts; the profile form rejects them.
export const AVATAR_HOSTS = [
  'avatars.githubusercontent.com',
  '*.googleusercontent.com'
];

/** @param {string} url */
export function isAllowedAvatarUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;

  return AVATAR_HOSTS.some(host =>
    host.startsWith('*.')
      ? parsed.hostname.endsWith(host.slice(1))
      : parsed.hostname === host
  );
}
