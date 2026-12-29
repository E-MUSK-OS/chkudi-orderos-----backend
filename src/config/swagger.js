import fs from "fs";
import path from "path";
import swaggerJsdoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"];

function loadMountCandidates() {
  try {
    const indexFile = path.resolve(process.cwd(), "src", "routes", "index.routes.js");
    const src = fs.readFileSync(indexFile, "utf8");
    const set = new Set();
    const re = /router\.use\(\s*["']([^"']+)["']/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (m[1] && m[1] !== "/") set.add(m[1]);
    }
    return Array.from(set).sort((a, b) => b.length - a.length);
  } catch {
    return [];
  }
}

const MOUNT_CANDIDATES = loadMountCandidates();

function camelToKebab(str) {
  return str
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();
}

function inferExampleForField(fieldName, rhs) {
  const enumMatch = rhs.match(/z\.enum\(\s*\[([^\]]+)\]/);
  if (enumMatch) {
    const first = enumMatch[1].split(",")[0]?.trim().replace(/^["']|["']$/g, "");
    if (first) return first;
  }
  if (/z\.coerce\.number|z\.number|optionalNumber/i.test(rhs)) {
    return fieldName.toLowerCase().includes("qty") ? 10 : 100;
  }
  if (/z\.boolean/i.test(rhs)) return true;
  if (/z\.array/i.test(rhs)) return [];
  const lower = fieldName.toLowerCase();
  if (lower.includes("date")) return "2026-12-29";
  if (lower.includes("email")) return "user@example.com";
  if (lower.includes("phone") || lower.includes("mobile")) return "9876543210";
  if (lower.includes("gst")) return "24AABCU9603R1ZM";
  if (lower.includes("amount") || lower.includes("rate") || lower.includes("price")) return 1000;
  if (lower.includes("qty") || lower.includes("quantity")) return 10;
  return `sample_${fieldName}`;
}

function loadValidationSchemas() {
  const map = {};
  try {
    const valDir = path.resolve(process.cwd(), "src", "validations");
    if (!fs.existsSync(valDir)) return map;
    for (const file of fs.readdirSync(valDir)) {
      if (!file.endsWith(".js")) continue;
      const base = file.replace(/\.validation\.js$|\.js$/, "");
      const kebab = camelToKebab(base);
      const src = fs.readFileSync(path.join(valDir, file), "utf8").replace(/\r\n/g, "\n");
      const blockMatch = src.match(/export\s+const\s+\w*Schema\s*=\s*z\.object\(\{([\s\S]*?)\n\}\)/);
      if (!blockMatch) continue;
      const body = blockMatch[1];
      const properties = {};
      const example = {};
      for (const line of body.split("\n")) {
        const fm = line.match(/^\s*([A-Za-z0-9_]+)\s*:\s*(.+)$/);
        if (!fm) continue;
        const [, fieldName, rhs] = fm;
        const isNum = /z\.coerce\.number|z\.number|optionalNumber/i.test(rhs);
        const isBool = /z\.boolean/i.test(rhs);
        const isArr = /z\.array/i.test(rhs);
        properties[fieldName] = {
          type: isNum ? "number" : isBool ? "boolean" : isArr ? "array" : "string",
        };
        example[fieldName] = inferExampleForField(fieldName, rhs);
      }
      if (Object.keys(properties).length > 0) {
        map[kebab] = { properties, example };
        map[`${kebab}s`] = { properties, example };
      }
    }
  } catch {
    // ignore
  }

  // Built-in examples for key routes
  map["auth/login"] = {
    properties: {
      email: { type: "string" },
      password: { type: "string" },
    },
    example: {
      email: "user@example.com",
      password: "your-password",
    },
  };
  map["purchase-indrafts"] = {
    properties: {
      indraftDate: { type: "string" },
      partyChallanNo: { type: "string" },
      partyId: { type: "string" },
      partyName: { type: "string" },
      items: { type: "array" },
      barcodes: { type: "array" },
    },
    example: {
      indraftDate: "2026-12-29",
      partyChallanNo: "CH-101",
      partyName: "DEVANG PATEL",
      items: [
        {
          productSku: "Cargo-5291-Dolphin",
          size: "M",
          receivableQty: 50,
          pendingQty: 20,
          receivedQty: 30,
          rate: 250,
          amount: 7500,
        },
      ],
      barcodes: [{ barcode: "BC-5291-M-001", sku: "Cargo-5291-Dolphin", size: "M", qty: 30 }],
    },
  };

  return map;
}

const VALIDATION_SCHEMAS = loadValidationSchemas();

function extractMountPrefix(layer) {
  if (typeof layer.path === "string" && layer.path !== "/") {
    return layer.path;
  }
  if (Array.isArray(layer.matchers) && layer.matchers[0]) {
    const matchFn = layer.matchers[0];
    for (const candidate of MOUNT_CANDIDATES) {
      try {
        const matched = matchFn(candidate);
        if (matched && matched.path === candidate) {
          return candidate;
        }
      } catch {
        // ignore
      }
    }
  }
  if (layer.regexp) {
    const src = layer.regexp.source || "";
    if (src === "^\\/?$" || src === "^\\/?(?=\\/|$)") return "";
    const cleaned = src
      .replace(/^\^/, "")
      .replace(/\\\/\?\(\?=\\\/\|\$\)$/, "")
      .replace(/\(\?=\\\/\|\$\)$/, "")
      .replace(/\\\//g, "/")
      .replace(/\$$/, "");
    if (cleaned && cleaned !== "/" && !cleaned.includes("(")) {
      return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
    }
  }
  return "";
}

function joinPaths(base, sub) {
  const b = (base || "").replace(/\/+$/, "");
  const s = (sub || "").replace(/^\/+/, "");
  if (!b && !s) return "/";
  if (!s) return b || "/";
  if (!b) return `/${s}`;
  return `${b}/${s}`;
}

function toOpenApiPath(expressPath) {
  return expressPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

function extractPathParams(openApiPath) {
  const matches = openApiPath.match(/\{([A-Za-z0-9_]+)\}/g) || [];
  return matches.map((m) => ({
    name: m.slice(1, -1),
    in: "path",
    required: true,
    schema: { type: "string" },
  }));
}

function formatTagFromPath(openApiPath) {
  const withoutPrefix = openApiPath.replace(/^\/api\/v1\/?/, "");
  const firstSeg = withoutPrefix.split("/").filter(Boolean)[0] || "General";
  if (firstSeg.startsWith("{")) return "General";
  return firstSeg
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function findBodySchema(openApiPath) {
  const rel = openApiPath.replace(/^\/api\/v1\/?/, "").replace(/\/\{[^}]+\}/g, "");
  if (VALIDATION_SCHEMAS[rel]) return VALIDATION_SCHEMAS[rel];
  const firstSeg = rel.split("/").filter(Boolean)[0] || "";
  if (VALIDATION_SCHEMAS[firstSeg]) return VALIDATION_SCHEMAS[firstSeg];
  return null;
}

function collectEndpoints(stack, prefix = "", out = []) {
  if (!Array.isArray(stack)) return out;
  for (const layer of stack) {
    if (layer.route && layer.route.path) {
      const routePaths = Array.isArray(layer.route.path)
        ? layer.route.path
        : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter((m) =>
        HTTP_METHODS.includes(m.toLowerCase())
      );
      for (const rp of routePaths) {
        const fullPath = joinPaths(prefix, rp);
        for (const method of methods) {
          out.push({ method: method.toLowerCase(), path: fullPath });
        }
      }
    } else if (layer.handle && Array.isArray(layer.handle.stack)) {
      const mount = extractMountPrefix(layer);
      collectEndpoints(layer.handle.stack, joinPaths(prefix, mount), out);
    }
  }
  return out;
}

export function buildSwaggerSpec(routes, extraRouters = []) {
  const baseSpec = swaggerJsdoc({
    definition: {
      openapi: "3.0.3",
      info: {
        title: "Chkudi OrderOS API",
        version: "1.0.0",
        description:
          "OpenAPI 3.0 documentation for all OrderOS backend endpoints. Use /api-docs.json to import into Postman or Swagger Editor.",
      },
      servers: [{ url: "/", description: "Current Server" }],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
          },
          cookieAuth: {
            type: "apiKey",
            in: "cookie",
            name: "accessToken",
          },
        },
      },
      security: [{ bearerAuth: [] }, { cookieAuth: [] }],
      paths: {},
    },
    apis: ["./src/routes/*.js"],
  });

  const collected = [
    ...collectEndpoints(routes?.stack, "/api/v1"),
    ...extraRouters.flatMap((r) => collectEndpoints(r?.stack, "")),
  ];

  const paths = { ...(baseSpec.paths || {}) };
  for (const { method, path: rawPath } of collected) {
    const openApiPath = toOpenApiPath(rawPath);
    if (!paths[openApiPath]) paths[openApiPath] = {};
    if (paths[openApiPath][method]) continue;

    const tag = formatTagFromPath(openApiPath);
    const parameters = extractPathParams(openApiPath);
    const bodySchema = ["post", "put", "patch"].includes(method)
      ? findBodySchema(openApiPath)
      : null;

    const operation = {
      tags: [tag],
      summary: `${method.toUpperCase()} ${openApiPath}`,
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(["post", "put", "patch"].includes(method)
        ? {
            requestBody: {
              required: false,
              content: {
                "application/json": {
                  schema: bodySchema
                    ? {
                        type: "object",
                        properties: bodySchema.properties,
                        example: bodySchema.example,
                      }
                    : {
                        type: "object",
                        example: {},
                      },
                },
              },
            },
          }
        : {}),
      responses: {
        200: { description: "Success" },
        401: { description: "Unauthorized" },
      },
    };
    paths[openApiPath][method] = operation;
  }

  const sortedPaths = Object.fromEntries(
    Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))
  );

  return {
    ...baseSpec,
    paths: sortedPaths,
  };
}

export function mountSwagger(app, routes, extraRouters = []) {
  const spec = buildSwaggerSpec(routes, extraRouters);

  const allowSwaggerCsp = (_req, res, next) => {
    res.removeHeader("Content-Security-Policy");
    next();
  };

  app.get("/api-docs.json", allowSwaggerCsp, (_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.send(spec);
  });

  app.use(
    "/api-docs",
    allowSwaggerCsp,
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      explorer: true,
      customSiteTitle: "OrderOS API Docs (Swagger)",
      customCss: `
        :root { color-scheme: light !important; }
        html, body, .swagger-ui, .swagger-ui .wrapper, .swagger-ui .scheme-container {
          background: #ffffff !important;
          color: #1e293b !important;
        }
        .swagger-ui .topbar { background-color: #1b1b1b !important; }
        .swagger-ui .topbar .download-url-wrapper input[type="text"] {
          background: #ffffff !important;
          color: #0f172a !important;
          border: 2px solid #547f00 !important;
        }
        .swagger-ui .topbar .download-url-wrapper .download-url-button {
          background: #547f00 !important;
          color: #ffffff !important;
          border-color: #547f00 !important;
        }
        .swagger-ui .topbar .dark-mode-toggle { display: none !important; }
        .swagger-ui .opblock-tag {
          border-bottom: 1px solid #e2e8f0 !important;
        }
        .swagger-ui pre.microlight,
        .swagger-ui .highlight-code pre {
          background: #1e293b !important;
          color: #f8fafc !important;
        }
        .swagger-ui pre.microlight span {
          color: inherit !important;
        }
        .swagger-ui .info .title,
        .swagger-ui .info h1,
        .swagger-ui .info h2,
        .swagger-ui .info h3,
        .swagger-ui .opblock-tag,
        .swagger-ui .opblock-tag a,
        .swagger-ui .opblock-summary-path,
        .swagger-ui .opblock-summary-path span,
        .swagger-ui .opblock .opblock-section-header h4,
        .swagger-ui table thead tr th,
        .swagger-ui table tbody tr td,
        .swagger-ui .parameter__name,
        .swagger-ui .response-col_status,
        .swagger-ui .model-title,
        .swagger-ui label {
          color: #0f172a !important;
        }
        .swagger-ui .info p,
        .swagger-ui .info .base-url,
        .swagger-ui .opblock-summary-description,
        .swagger-ui .opblock-description-wrapper,
        .swagger-ui .opblock-description-wrapper p,
        .swagger-ui .opblock-external-docs-wrapper p,
        .swagger-ui .opblock-title_normal p,
        .swagger-ui .opblock-body,
        .swagger-ui .parameter__type,
        .swagger-ui .response-col_description,
        .swagger-ui .response-col_links,
        .swagger-ui .response-col_links i,
        .swagger-ui .responses-header td,
        .swagger-ui .responses-inner h4,
        .swagger-ui .responses-inner h5,
        .swagger-ui .tab li,
        .swagger-ui .tab li button.tablinks,
        .swagger-ui .renderedMarkdown p {
          color: #334155 !important;
        }
        .swagger-ui .model-box,
        .swagger-ui .model,
        .swagger-ui .model span,
        .swagger-ui .prop-name,
        .swagger-ui .prop-type {
          color: #0f172a !important;
          background: #f8fafc !important;
        }
        .swagger-ui .filter-container .operation-filter-input {
          background: #ffffff !important;
          color: #0f172a !important;
          border: 1px solid #cbd5e1 !important;
        }
        .swagger-ui .opblock.opblock-get { background: rgba(97, 175, 254, 0.1) !important; border-color: #61affe !important; }
        .swagger-ui .opblock.opblock-post { background: rgba(73, 204, 144, 0.1) !important; border-color: #49cc90 !important; }
        .swagger-ui .opblock.opblock-put { background: rgba(252, 161, 48, 0.1) !important; border-color: #fca130 !important; }
        .swagger-ui .opblock.opblock-patch { background: rgba(80, 227, 194, 0.1) !important; border-color: #50e3c2 !important; }
        .swagger-ui .opblock.opblock-delete { background: rgba(249, 62, 62, 0.1) !important; border-color: #f93e3e !important; }
        .swagger-ui .opblock .opblock-section-header { background: #f8fafc !important; }
        .swagger-ui .btn { color: #0f172a !important; background: #ffffff !important; border-color: #94a3b8 !important; }
        .swagger-ui .btn.authorize { color: #15803d !important; border-color: #22c55e !important; }
        .swagger-ui .btn.execute { background: #2563eb !important; color: #ffffff !important; border-color: #2563eb !important; }
        .swagger-ui select { background: #ffffff !important; color: #0f172a !important; border-color: #cbd5e1 !important; }
        .swagger-ui svg { fill: #334155 !important; }
        .swagger-ui .topbar svg { fill: currentColor !important; }
        .swagger-ui .dialog-ux .modal-ux,
        .swagger-ui .dialog-ux .modal-ux-header,
        .swagger-ui .dialog-ux .modal-ux-content,
        .swagger-ui .auth-container {
          background: #ffffff !important;
          color: #0f172a !important;
          border-color: #e2e8f0 !important;
        }
        .swagger-ui .dialog-ux .modal-ux h3,
        .swagger-ui .dialog-ux .modal-ux h4,
        .swagger-ui .dialog-ux .modal-ux p,
        .swagger-ui .dialog-ux .modal-ux code,
        .swagger-ui .dialog-ux .modal-ux span {
          color: #0f172a !important;
          background: transparent !important;
        }
        .swagger-ui input[type="text"],
        .swagger-ui input[type="password"],
        .swagger-ui textarea {
          background: #ffffff !important;
          color: #0f172a !important;
          border: 1px solid #cbd5e1 !important;
        }
        html:has(.dialog-ux),
        body:has(.dialog-ux) {
          overflow: hidden !important;
        }
        .swagger-ui .dialog-ux .modal-ux {
          max-height: 90vh !important;
          overflow-y: auto !important;
        }
      `,
      swaggerOptions: {
        persistAuthorization: true,
        docExpansion: "none",
        filter: true,
        displayRequestDuration: true,
      },
      customJsStr: `
        (function () {
          var origBundle = window.SwaggerUIBundle;
          if (typeof origBundle === "function") {
            window.SwaggerUIBundle = function (cfg) {
              cfg = cfg || {};
              cfg.plugins = (cfg.plugins || []).concat([
                function () {
                  return {
                    fn: {
                      opsFilter: function (taggedOps, phrase) {
                        var q = (phrase || "").toLowerCase().trim();
                        if (!q) return taggedOps;
                        return taggedOps.filter(function (_val, tag) {
                          return String(tag || "").toLowerCase().indexOf(q) !== -1;
                        });
                      }
                    }
                  };
                }
              ]);
              return origBundle.call(this, cfg);
            };
            Object.assign(window.SwaggerUIBundle, origBundle);
          }
        })();
      `,
    })
  );
}
