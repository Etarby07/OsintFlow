import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
}

export function isPrivateIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const value = ipv4ToInt(ip);
    const ranges: Array<[string, number]> = [
      ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
      ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
      ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
      ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
      ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
    ];
    return ranges.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (value & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (version === 6) {
    const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice(7);
      return isIP(mapped) === 4 ? isPrivateIp(mapped) : true;
    }
    const first = Number.parseInt(normalized.split(":")[0] || "0", 16);
    return (
      (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
      (first & 0xffc0) === 0xfe80 || // link local fe80::/10
      (first & 0xff00) === 0xff00 || // multicast
      normalized.startsWith("2001:db8:") // documentation
    );
  }
  return true;
}

export function privateTargetsAllowed(): boolean {
  return process.env.ALLOW_PRIVATE_TARGETS === "true";
}

export async function assertPublicUrl(input: string | URL): Promise<URL> {
  const url = input instanceof URL ? new URL(input.href) : new URL(input);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Solo se permiten URLs HTTP o HTTPS");
  }
  if (url.username || url.password) {
    throw new Error("No se permiten credenciales dentro de la URL");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!hostname) throw new Error("URL sin host");
  if (privateTargetsAllowed()) return url;

  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (port !== 80 && port !== 443) {
    throw new Error("Solo se permiten los puertos 80 y 443");
  }
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa")
  ) {
    throw new Error("Destino local bloqueado");
  }
  const addresses = isIP(hostname)
    ? [{ address: hostname }]
    : await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateIp(address))) {
    throw new Error("Destino privado o reservado bloqueado");
  }
  return url;
}

export async function assertPublicHost(hostname: string): Promise<void> {
  await assertPublicUrl(`https://${hostname.replace(/^\[|\]$/g, "")}/`);
}

export interface SafeFetchOptions extends RequestInit {
  maxRedirects?: number;
}

/**
 * Fetch with a total deadline and SSRF validation on the initial URL and on
 * every redirect. The deadline signal remains active while the caller reads
 * the body, so slow-drip responses are also bounded.
 */
export async function safeFetch(
  input: string,
  opts: SafeFetchOptions = {},
  timeoutMs = 8000,
): Promise<Response> {
  const { maxRedirects = 5, redirect = "follow", signal: callerSignal, ...init } = opts;
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  let url = await assertPublicUrl(input);
  let method = (init.method ?? "GET").toUpperCase();
  let body = init.body;

  for (let hop = 0; ; hop++) {
    const response = await fetch(url, {
      ...init,
      method,
      body,
      redirect: "manual",
      signal,
    });
    const location = response.headers.get("location");
    const isRedirect = response.status >= 300 && response.status < 400 && location;
    if (!isRedirect || redirect === "manual" || redirect === "error") return response;
    if (hop >= maxRedirects) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Demasiadas redirecciones");
    }
    await response.body?.cancel().catch(() => undefined);
    url = await assertPublicUrl(new URL(location, url));
    if ([301, 302, 303].includes(response.status) && method !== "GET" && method !== "HEAD") {
      method = "GET";
      body = undefined;
    }
  }
}

export const fetchWithTimeout = safeFetch;

export async function readLimitedText(response: Response, maxBytes = 1_000_000): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("Respuesta demasiado grande");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function readLimitedJson<T = unknown>(
  response: Response,
  maxBytes = 1_000_000,
): Promise<T> {
  return JSON.parse(await readLimitedText(response, maxBytes)) as T;
}

export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export class TtlCache<V> {
  private entries = new Map<string, { value: V; expires: number }>();
  constructor(private maxEntries = 500) {}
  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: V, ttlMs: number): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: Date.now() + ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
