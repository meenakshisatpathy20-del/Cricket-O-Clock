/** Takes anything that looks private out of an error message before it is stored: addresses, passwords in links, keys and tokens. */
export const hideSecrets = (text: string) => text
  .replace(/\/\/[^\s/@]+@/g, '//[hidden]@')
  .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '[email]')
  .replace(/\?[^\s"')]+=[^\s"')]*/g, '?[hidden]')
  .replace(/\b(bearer|password|secret|token|api[_-]?key)(["']?\s*[:=]?\s*["']?)[^\s"',;]{6,}/gi, '$1$2[hidden]')
  .replace(/[\w-]{12,}\.[\w-]{12,}\.[\w-]{12,}/g, '[token]')
  .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{28,}/gi, '[key]');
