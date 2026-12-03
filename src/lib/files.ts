import path from 'node:path';

/** Text files that are part of the deck's source; everything else is an asset. */
const SOURCE_EXT = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.txt', '.md', '.xml', '.csv', '.py']);

export function classify(p: string): 'source' | 'asset' {
  return SOURCE_EXT.has(path.posix.extname(p).toLowerCase()) ? 'source' : 'asset';
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.csv': 'text/csv; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export function contentTypeFor(p: string): string {
  return TYPES[path.posix.extname(p).toLowerCase()] ?? 'application/octet-stream';
}

export function isImage(p: string): boolean {
  return contentTypeFor(p).startsWith('image/');
}
export function isFont(p: string): boolean {
  return contentTypeFor(p).startsWith('font/');
}

/** A deck path: relative, forward slashes, no "..", no empty segments. Returns an error message or null. */
export function pathProblem(p: string): string | null {
  if (!p || p.length > 300) return 'path must be 1-300 characters';
  if (p.includes('\\')) return 'use forward slashes';
  if (p.startsWith('/')) return 'path must be relative';
  if (/[\0-\x1f]/.test(p)) return 'path has control characters';
  const parts = p.split('/');
  if (parts.some((s) => s === '' || s === '.' || s === '..')) return 'path must not contain empty, "." or ".." segments';
  return null;
}
