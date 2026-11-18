import type { ApiEndpoint } from "./api-endpoint-catalog";

const DOCUMENTED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function toOpenApiPath(routePath: string): string | null {
  if (routePath.includes("*") || routePath.includes("(") || routePath.includes(")")) return null;
  const normalized = routePath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
  return normalized.includes(":") ? null : normalized;
}

function operationId(method: string, path: string): string {
  const value = `${method}-${path}`
    .replace(/[{}]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `api-${value || "root"}`;
}

function response(description: string, includeBody = true) {
  return {
    description,
    ...(includeBody
      ? { content: { "application/json": { schema: {} } } }
      : {}),
  };
}

export function buildOpenApiDocument(
  endpoints: ApiEndpoint[],
  options: { production: boolean; writeTestingEnabled: boolean },
) {
  const paths: Record<string, Record<string, unknown>> = {};
  const tags = new Set<string>();

  for (const endpoint of endpoints) {
    const method = endpoint.method.toUpperCase();
    const path = toOpenApiPath(endpoint.path);
    if (!path || !DOCUMENTED_METHODS.has(method)) continue;
    const pathParams = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
    const operation: Record<string, unknown> = {
      operationId: operationId(method, path),
      tags: [endpoint.group],
      summary: `${method} ${endpoint.path}`,
      description: WRITE_METHODS.has(method)
        ? "This route runs against the isolated API test database in development. Use a disposable test record; this endpoint can change data."
        : "This route is discovered from the registered API. The response shown by Swagger is produced by the live endpoint.",
      responses: {
        "200": response("Successful response"),
        "201": response("Created response"),
        "204": response("Successful response with no body", false),
        "400": response("Invalid request"),
        "401": response("Authentication required"),
        "403": response("Permission denied"),
        "404": response("Record not found"),
        "409": response("Conflicting request"),
        "500": response("Server error"),
      },
    };

    if (pathParams.length > 0) {
      operation.parameters = pathParams.map((name) => ({
        name,
        in: "path",
        required: true,
        schema: { type: "string" },
      }));
    }
    if (WRITE_METHODS.has(method)) {
      operation.requestBody = {
        required: false,
        description: "Enter the JSON body accepted by this endpoint. Check its response for validation errors.",
        content: {
          "application/json": {
            schema: {},
            example: {},
          },
        },
      };
    }

    (paths[path] ??= {})[method.toLowerCase()] = operation;
    tags.add(endpoint.group);
  }

  const production = options.production;
  return {
    openapi: "3.1.0",
    info: {
      title: "Restaurant Management API",
      version: "1.0.0",
      description: production
        ? "Authenticated API reference. Try it out is read-only on the production site."
        : options.writeTestingEnabled
          ? "Authenticated API reference. All Try it out calls use the isolated API test database."
          : "Authenticated API reference. Try it out is read-only until a separate isolated test database is configured.",
    },
    servers: [{
      url: production || !options.writeTestingEnabled ? "/api" : "/api/test",
      description: production
        ? "Production API (read-only from this page)"
        : options.writeTestingEnabled
          ? "Isolated API test server"
          : "Preview API (read-only from this page)",
    }],
    tags: [...tags].sort().map((name) => ({ name })),
    paths,
  };
}

export function swaggerSubmitMethods(writeTestingEnabled: boolean): string[] {
  return writeTestingEnabled ? ["get", "post", "put", "patch", "delete"] : ["get"];
}
