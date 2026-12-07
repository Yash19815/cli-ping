import test from "node:test";
import assert from "node:assert/strict";
import {
  detectLocalLanIpv4,
  generateTopic,
  normalizeServerUrl,
} from "../src/ntfy.mjs";

test("detectLocalLanIpv4 prefers physical RFC1918 LAN IPv4 over virtual adapters", () => {
  const fakeIfaces = {
    "Loopback Pseudo-Interface 1": [
      { address: "127.0.0.1", family: "IPv4", internal: true },
    ],
    "vEthernet (WSL)": [
      { address: "172.25.16.1", family: "IPv4", internal: false },
    ],
    docker0: [
      { address: "172.17.0.1", family: "IPv4", internal: false },
    ],
    "Wi-Fi": [
      { address: "fe80::1", family: "IPv6", internal: false },
      { address: "169.254.10.20", family: "IPv4", internal: false },
      { address: "192.168.1.42", family: "IPv4", internal: false },
    ],
  };

  assert.equal(detectLocalLanIpv4(fakeIfaces), "192.168.1.42");
});

test("detectLocalLanIpv4 returns null when no external IPv4 exists", () => {
  assert.equal(
    detectLocalLanIpv4({
      lo: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
    }),
    null
  );
});

test("normalizeServerUrl handles schemes, trailing slashes, and bare host:port", () => {
  assert.equal(normalizeServerUrl("https://ntfy.example.com/"), "https://ntfy.example.com");
  assert.equal(normalizeServerUrl("192.168.1.50:8085"), "http://192.168.1.50:8085");
  assert.equal(normalizeServerUrl("ftp://bad.example.com"), null);
  assert.equal(normalizeServerUrl("not a url"), null);
});

test("generateTopic produces sanitized <prefix>-<16-hex>", () => {
  assert.match(generateTopic("My Work!"), /^my-work-[0-9a-f]{16}$/);
});
