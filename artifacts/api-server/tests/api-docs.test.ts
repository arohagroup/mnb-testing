import { describe, expect, it } from "vitest";
import { Router } from "express";
import apiRouter from "../src/routes";
import { collectApiEndpoints } from "../src/routes/api-endpoint-catalog";
import { buildOpenApiDocument, swaggerSubmitMethods } from "../src/routes/api-openapi";
import { getPermissionForPath } from "../src/middlewares/authorization";

describe("collectApiEndpoints", () => {
  it("lists methods from nested routers and groups them by module", () => {
    const financeRoutes = Router();
    financeRoutes.get("/journal-entries", (_req, res) => res.json([]));
    financeRoutes.post("/journal-entries", (_req, res) => res.status(201).end());

    const root = Router();
    root.use(financeRoutes);
    root.get("/healthz", (_req, res) => res.json({ status: "ok" }));

    expect(collectApiEndpoints(root)).toEqual([
      { method: "GET", path: "/journal-entries", group: "Finance" },
      { method: "POST", path: "/journal-entries", group: "Finance" },
      { method: "GET", path: "/healthz", group: "System" },
    ]);
  });

  it("does not list the documentation routes themselves", () => {
    const root = Router();
    root.get("/docs", (_req, res) => res.end());
    root.get("/docs/endpoints", (_req, res) => res.json([]));
    root.get("/doc", (_req, res) => res.redirect("/docs"));
    root.get("/vendors", (_req, res) => res.json([]));

    expect(collectApiEndpoints(root).map(({ path }) => path)).toEqual(["/vendors"]);
  });

  it("keeps API documentation restricted to administrators", () => {
    expect(getPermissionForPath("/docs")).toBe("admin");
    expect(getPermissionForPath("/docs/endpoints")).toBe("admin");
    expect(getPermissionForPath("/doc")).toBe("admin");
  });

  it("discovers the application's mounted API routes", () => {
    const endpoints = collectApiEndpoints(apiRouter);
    expect(endpoints.length).toBeGreaterThan(150);
    expect(endpoints).toContainEqual({
      method: "GET",
      path: "/journal-entries",
      group: "Finance",
    });
    expect(endpoints).toContainEqual({
      method: "POST",
      path: "/goods-receiving",
      group: "Purchase",
    });
  });

  it("builds a Swagger document with path parameters and all write verbs", () => {
    const document = buildOpenApiDocument([
      { method: "GET", path: "/vendors/:id", group: "Purchase" },
      { method: "POST", path: "/vendors", group: "Purchase" },
      { method: "PUT", path: "/vendors/:id", group: "Purchase" },
      { method: "PATCH", path: "/vendors/:id/status", group: "Purchase" },
      { method: "DELETE", path: "/vendors/:id", group: "Purchase" },
    ], { production: false, writeTestingEnabled: true });

    expect(document.servers[0]?.url).toBe("/api/test");
    expect(Object.keys(document.paths)).toEqual(["/vendors/{id}", "/vendors", "/vendors/{id}/status"]);
    expect(document.paths["/vendors/{id}"]).toHaveProperty("delete");
    expect(document.paths["/vendors/{id}"]).toHaveProperty("put");
    expect(document.paths["/vendors/{id}"]).toHaveProperty("get");
    expect(document.paths["/vendors/{id}/status"]).toHaveProperty("patch");
    expect(document.paths["/vendors/{id}"]?.get).toMatchObject({
      parameters: [{ name: "id", in: "path", required: true }],
    });
    expect(document.paths["/vendors"]?.post).toHaveProperty("requestBody");
  });

  it("limits Swagger Try it out to GET on production", () => {
    expect(swaggerSubmitMethods(false)).toEqual(["get"]);
    expect(swaggerSubmitMethods(true)).toEqual(["get", "post", "put", "patch", "delete"]);

    const readOnlyDocument = buildOpenApiDocument([], {
      production: false,
      writeTestingEnabled: false,
    });
    expect(readOnlyDocument.servers[0]?.url).toBe("/api");
  });
});
