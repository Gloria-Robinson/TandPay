import { afterAll, describe, expect, it } from "vitest";
import { app } from "../src/server.js";

describe("signup and dashboard pages", () => {
  afterAll(async () => app.close());

  it("shows signup before the dashboard at the root route", async () => {
    const response = await app.inject({ method: "GET", url: "/" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("Create your account");
    expect(response.body).toContain("whatsappPhone");
    expect(response.body).toContain("/api/signup");
  });

  it("serves the wallet dashboard at /dashboard", async () => {
    const response = await app.inject({ method: "GET", url: "/dashboard" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("Total wallet balance");
    expect(response.body).toContain("/api/dashboard");
  });

  it("requires a selected account before returning dashboard data", async () => {
    const response = await app.inject({ method: "GET", url: "/api/dashboard" });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Select a demo account first." });
  });
});
