import { afterAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/server.js";
import { prisma } from "../src/modules/dashboard/prisma.js";

describe("signup and dashboard pages", () => {
  afterAll(async () => app.close());

  it("shows the public landing page at the root route", async () => {
    const response = await app.inject({ method: "GET", url: "/" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("Your shillings.");
    expect(response.body).toContain('href="/signup"');
    expect(response.body).toContain("TANDUSD on Stellar testnet");
  });

  it("keeps the landing page available when a session cookie is present", async () => {
    const sessionLookup = vi.spyOn(prisma.accountSession, "findUnique");
    const response = await app.inject({
      method: "GET",
      url: "/",
      headers: { cookie: `tandpay_session=${"a".repeat(43)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("Your shillings.");
    expect(response.headers.location).toBeUndefined();
    expect(sessionLookup).not.toHaveBeenCalled();
    sessionLookup.mockRestore();
  });

  it("shows signup before the dashboard at the signup route", async () => {
    const response = await app.inject({ method: "GET", url: "/signup" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("Create your account");
    expect(response.body).toContain("whatsappPhone");
    expect(response.body).toContain("/api/signup");
  });

  it("redirects unauthenticated dashboard requests to sign in", async () => {
    const response = await app.inject({ method: "GET", url: "/dashboard" });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("/login");
  });

  it("requires authentication before returning dashboard data", async () => {
    const response = await app.inject({ method: "GET", url: "/api/dashboard" });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "Sign in to continue." });
  });
});
