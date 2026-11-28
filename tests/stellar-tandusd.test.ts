import { describe, expect, it } from "vitest";
import {
  STELLAR_TESTNET_RPC,
  TANDUSD_ASSET_CODE,
  isStellarPublicKey,
  stellarBaseUnitsToDecimal,
  stellarDecimalToMicro,
} from "../src/modules/stellar/tandusd.js";

describe("TANDUSD Stellar helpers", () => {
  it("uses a clearly labelled demo asset", () => expect(TANDUSD_ASSET_CODE).toBe("TANDUSD"));

  it("uses a configurable Stellar RPC endpoint instead of Horizon", () => {
    expect(STELLAR_TESTNET_RPC).toMatch(/^https:\/\//);
    expect(STELLAR_TESTNET_RPC).not.toContain("horizon");
  });

  it("validates public keys without accepting secrets", () => {
    expect(isStellarPublicKey("GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe(true);
    expect(isStellarPublicKey("SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF")).toBe(false);
  });

  it("converts seven-decimal Stellar balances to six-decimal application units", () => {
    expect(stellarDecimalToMicro("12.3456789")).toBe(12_345_678n);
    expect(stellarDecimalToMicro("2")).toBe(2_000_000n);
  });

  it("converts RPC trustline base units into Stellar decimal amounts", () => {
    expect(stellarBaseUnitsToDecimal("123456789")).toBe("12.3456789");
    expect(stellarBaseUnitsToDecimal("0")).toBe("0.0000000");
  });
});
