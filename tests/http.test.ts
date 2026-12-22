import { describe, expect, test } from "bun:test";
import {
  assertPublicUrl,
  isPrivateIp,
  mapLimit,
  readLimitedText,
  TtlCache,
} from "../src/lib/server/http";

describe("SSRF guard", () => {
  test("blocks private and reserved IPs", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.1.1", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "fe80::1"]) {
      expect(isPrivateIp(ip)).toBe(true);
    }
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });

  test("rejects local URLs, credentials and non-web ports", async () => {
    await expect(assertPublicUrl("http://127.0.0.1/admin")).rejects.toThrow();
    await expect(assertPublicUrl("http://localhost:3000")).rejects.toThrow();
    await expect(assertPublicUrl("https://user:pass@example.com")).rejects.toThrow();
    await expect(assertPublicUrl("https://example.com:8443")).rejects.toThrow();
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow();
  });
});

describe("bounded helpers", () => {
  test("readLimitedText rejects oversized bodies", async () => {
    await expect(readLimitedText(new Response("123456"), 5)).rejects.toThrow();
    await expect(readLimitedText(new Response("12345"), 5)).resolves.toBe("12345");
  });

  test("mapLimit preserves order", async () => {
    const out = await mapLimit([3, 1, 2], 2, async (n) => n * 2);
    expect(out).toEqual([6, 2, 4]);
  });

  test("TtlCache evicts oldest entries", () => {
    const cache = new TtlCache<number>(2);
    cache.set("a", 1, 1000);
    cache.set("b", 2, 1000);
    cache.set("c", 3, 1000);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("c")).toBe(3);
  });
});
