const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
  '::1',
  '[::1]',
]);

export function validatePublicHttpUrl(raw: string): {
  ok: boolean;
  url?: URL;
  reason?: string;
} {
  if (!raw || typeof raw !== 'string') {
    return { ok: false, reason: 'URL 不能为空' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 2048 || /[\s\r\n\t]/.test(trimmed)) {
    return { ok: false, reason: 'URL 格式无效或包含非法空白字符' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: '无法解析该 URL，请以 https:// 开头' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: '仅允许 http 或 https 协议链接' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: '不允许包含凭据信息的 URL' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    return { ok: false, reason: '禁止访问本地或内网保留地址' };
  }

  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return { ok: false, reason: '禁止访问内网域名' };
  }

  // Block pure integer IPv4 representations like http://2130706433
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { ok: false, reason: '禁止使用非标准数字 IP 地址' };
  }

  // Block private IPv4 ranges
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    if (PRIVATE_IPV4_PATTERNS.some((re) => re.test(host))) {
      return { ok: false, reason: '禁止访问私有或回环 IP 地址' };
    }
  }

  // Block IPv6 loopback / link-local / unique local
  const cleanV6 = host.replace(/^\[|\]$/g, '');
  if (cleanV6.includes(':')) {
    if (
      cleanV6 === '::1' ||
      cleanV6 === '::' ||
      cleanV6.startsWith('fe80:') ||
      cleanV6.startsWith('fc') ||
      cleanV6.startsWith('fd') ||
      cleanV6.startsWith('::ffff:')
    ) {
      return { ok: false, reason: '禁止访问私有 IPv6 地址' };
    }
  }

  return { ok: true, url: parsed };
}

export function sanitizeExternalHref(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
