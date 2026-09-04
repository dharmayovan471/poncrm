export const ACCESS_TOKEN_COOKIE = 'pon_access_token';
export const REFRESH_TOKEN_COOKIE = 'pon_refresh_token';

export function accessTokenMaxAgeSeconds(): number {
  const ttl = process.env.JWT_ACCESS_TTL ?? '15m';
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 15 * 60;
  const value = Number(match[1]);
  const unitSeconds = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return value * unitSeconds;
}

export function refreshTokenMaxAgeSeconds(): number {
  const ttl = process.env.JWT_REFRESH_TTL ?? '30d';
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 30 * 86400;
  const value = Number(match[1]);
  const unitSeconds = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return value * unitSeconds;
}
