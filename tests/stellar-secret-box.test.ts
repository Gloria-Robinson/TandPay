import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptStellarSecret, encryptStellarSecret } from "../src/modules/stellar/secret-box.js";

describe("Stellar wallet secret encryption", () => {
  it("round trips a secret without storing plaintext", () => {
    const key = randomBytes(32).toString("base64");
    const secret = "SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
    const encrypted = encryptStellarSecret(secret, key);
    expect(encrypted).not.toContain(secret);
    expect(decryptStellarSecret(encrypted, key)).toBe(secret);
  });

  it("rejects invalid key material", () => {
    expect(() => encryptStellarSecret("secret", "not-a-32-byte-key")).toThrow(/32 bytes/);
  });
});
