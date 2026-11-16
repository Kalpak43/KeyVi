import { randomBytes } from 'node:crypto';

/** Short, URL-safe project id (12 chars, base36). */
export function newProjectId(): string {
  const bytes = randomBytes(9);
  let n = BigInt('0x' + bytes.toString('hex'));
  let out = '';
  while (out.length < 12) {
    out += (n % 36n).toString(36);
    n /= 36n;
  }
  return out;
}
