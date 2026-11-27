import { describe, expect, it } from "vitest";
import { isStellarPublicKey } from "../src/modules/stellar/usdc.js";

describe("Stellar testnet USDC wallet addresses", () => {
  it("accepts valid Stellar public keys and rejects secrets or malformed addresses", () => {
    expect(isStellarPublicKey("GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe(true);
    expect(isStellarPublicKey("not-a-stellar-address")).toBe(false);
    expect(isStellarPublicKey("SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF")).toBe(false);
  });
});
