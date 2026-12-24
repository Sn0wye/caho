export function getUsernameInitials(username: string) {
  const initials = username
    .trim()
    .split(/\s+/)
    // Spread by character, not UTF-16 unit, so an emoji isn't cut in half.
    .map(word => [...word][0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return initials;
}
