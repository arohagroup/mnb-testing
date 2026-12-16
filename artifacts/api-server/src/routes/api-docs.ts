import { Router, type IRouter } from "express";
import type { RequestHandler } from "express";
import swaggerUi from "swagger-ui-express";
import { isIsolatedDatabaseTarget } from "@workspace/db";
import { hasModulePermission, type StaffPrincipal } from "../middlewares/authorization";
import type { ApiEndpoint } from "./api-endpoint-catalog";
import { buildOpenApiDocument, swaggerSubmitMethods } from "./api-openapi";

const requireAdmin: RequestHandler = (req, res, next) => {
  if (!hasModulePermission(req.staff as StaffPrincipal | undefined, "admin")) {
    res.status(403).json({ error: "API documentation is available to administrators only." });
    return;
  }
  next();
};

export function createApiDocsRouter(getEndpoints: () => ApiEndpoint[]): IRouter {
  const router = Router();
  const production = process.env.NODE_ENV === "production" && process.env.API_TEST_MODE !== "true";
  const writeTestingEnabled = !production && isIsolatedDatabaseTarget(
    process.env.API_TEST_DATABASE_URL,
    [
      process.env.NEON_DATABASE_URL,
      process.env.DATABASE_URL,
      process.env.PRODUCTION_NEON_DATABASE_URL,
      process.env.BACKUP_DATABASE_URL,
    ],
  );

  router.get("/doc", requireAdmin, (_req, res) => {
    res.redirect(308, "/api/docs");
  });

  router.get("/docs/openapi.json", requireAdmin, (_req, res) => {
    res.json(buildOpenApiDocument(getEndpoints(), { production, writeTestingEnabled }));
  });

  const noStoreSwaggerAssets = swaggerUi.serveWithOptions({
    setHeaders: (res) => {
      res.setHeader("Cache-Control", "no-store");
    },
  });

  router.use(
    "/docs",
    requireAdmin,
    (_req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    },
    noStoreSwaggerAssets,
    swaggerUi.setup(undefined, {
      swaggerOptions: {
        url: "/api/docs/openapi.json",
        withCredentials: true,
        supportedSubmitMethods: swaggerSubmitMethods(writeTestingEnabled),
        docExpansion: "list",
        displayRequestDuration: true,
      },
    }),
  );

  return router;
}
