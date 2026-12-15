import { PrismaClient } from "@prisma/client";
import {
  activityContextStorage,
  SKIP_PRISMA_LOG_MODELS,
  pickLabelFromObject,
  sanitizeForLog,
  computeFieldChanges,
} from "../utils/activityContext.js";

export const basePrisma = new PrismaClient({
  log: ["warn"],
  omit: {
    webstore: {
      authToken: true, secretKey: true, awsAccessKey: true,
      spapiOauthCode: true, mwsAuthToken: true, refreshToken: true, accessToken: true,
      spClientId: true, spClientSecret: true, spAwsAccessKey: true, spAwsSecretKey: true,
    },
  },
});

const MUTATION_OPS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

function resolveDelegateName(client, modelName) {
  if (!modelName || typeof modelName !== "string") return null;
  const camel = modelName.charAt(0).toLowerCase() + modelName.slice(1);
  if (camel in client) return camel;
  const lower = modelName.toLowerCase();
  for (const key of Object.keys(client)) {
    if (key.toLowerCase() === lower) return key;
  }
  return null;
}

async function safePreReadSingle(delegate, where, include) {
  if (!delegate || !where) return null;
  try {
    if (include && typeof include === "object") {
      return await basePrisma[delegate].findUnique({ where, include });
    }
    return await basePrisma[delegate].findUnique({ where });
  } catch {
    try {
      return await basePrisma[delegate].findUnique({ where });
    } catch {
      return null;
    }
  }
}

async function safePreReadMany(delegate, where, take = 25) {
  if (!delegate) return [];
  try {
    return await basePrisma[delegate].findMany({
      where: where || undefined,
      take,
    });
  } catch {
    return [];
  }
}

const extendedPrisma = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!MUTATION_OPS.has(operation) || SKIP_PRISMA_LOG_MODELS.has(model)) {
          return query(args);
        }

        const ctx = activityContextStorage.getStore();
        if (!ctx || !Array.isArray(ctx.events)) {
          return query(args);
        }

        const delegate = resolveDelegateName(basePrisma, model);
        let beforeRecord = null;
        let beforeRecords = [];

        if (operation === "update" || operation === "upsert" || operation === "delete") {
          beforeRecord = await safePreReadSingle(delegate, args?.where, args?.include);
        } else if (operation === "updateMany" || operation === "deleteMany") {
          beforeRecords = await safePreReadMany(delegate, args?.where, 25);
        }

        const result = await query(args);

        try {
          if (operation === "create") {
            const target = result && typeof result === "object" ? result : args?.data;
            ctx.events.push({
              model,
              operation: "CREATE",
              entityId: result?.id ? String(result.id) : null,
              label: pickLabelFromObject(target) || pickLabelFromObject(args?.data),
              afterRecord: target,
              changes: [],
            });
          } else if (operation === "createMany" || operation === "createManyAndReturn") {
            const list = Array.isArray(result)
              ? result
              : Array.isArray(args?.data)
              ? args.data
              : args?.data
              ? [args.data]
              : [];
            const first = list[0] || null;
            const count = Array.isArray(result)
              ? result.length
              : typeof result?.count === "number"
              ? result.count
              : list.length;
            ctx.events.push({
              model,
              operation: "CREATE",
              entityId: first?.id ? String(first.id) : null,
              label: pickLabelFromObject(list),
              count,
              afterRecord: first,
              changes: [],
            });
          } else if (operation === "update") {
            const target = result && typeof result === "object" ? result : beforeRecord;
            const changes = computeFieldChanges(beforeRecord, args?.data, result);
            ctx.events.push({
              model,
              operation: "UPDATE",
              entityId: result?.id
                ? String(result.id)
                : beforeRecord?.id
                ? String(beforeRecord.id)
                : args?.where?.id
                ? String(args.where.id)
                : null,
              label:
                pickLabelFromObject(target) ||
                pickLabelFromObject(beforeRecord) ||
                pickLabelFromObject(args?.data),
              beforeRecord,
              afterRecord: result,
              changes,
            });
          } else if (operation === "upsert") {
            const isUpdate = Boolean(beforeRecord);
            const target = result && typeof result === "object" ? result : args?.create || args?.update;
            const opType = isUpdate ? "UPDATE" : "CREATE";
            const changes = isUpdate
              ? computeFieldChanges(beforeRecord, args?.update, result)
              : [];
            ctx.events.push({
              model,
              operation: opType,
              entityId: result?.id ? String(result.id) : null,
              label:
                pickLabelFromObject(target) ||
                pickLabelFromObject(beforeRecord) ||
                pickLabelFromObject(args?.create) ||
                pickLabelFromObject(args?.update),
              beforeRecord,
              afterRecord: result,
              changes,
            });
          } else if (operation === "updateMany" || operation === "updateManyAndReturn") {
            const list = Array.isArray(result) && result.length > 0 ? result : beforeRecords;
            const firstBefore = beforeRecords[0] || null;
            const firstAfter = Array.isArray(result) ? result[0] || null : null;
            const count = Array.isArray(result)
              ? result.length
              : typeof result?.count === "number"
              ? result.count
              : beforeRecords.length;
            if (count > 0 || beforeRecords.length > 0) {
              const changes = firstBefore
                ? computeFieldChanges(firstBefore, args?.data, firstAfter)
                : computeFieldChanges(null, args?.data, firstAfter);
              let label = pickLabelFromObject(list);
              if (label && count > 1 && !String(label).includes("(+")) {
                label = `${label} (+${count - 1} more)`;
              }
              ctx.events.push({
                model,
                operation: "UPDATE",
                entityId: firstBefore?.id ? String(firstBefore.id) : null,
                label,
                count,
                beforeRecord: firstBefore,
                afterRecord: firstAfter || args?.data,
                changes,
              });
            }
          } else if (operation === "delete") {
            const target =
              beforeRecord || (result && typeof result === "object" ? result : args?.where);
            ctx.events.push({
              model,
              operation: "DELETE",
              entityId: beforeRecord?.id
                ? String(beforeRecord.id)
                : result?.id
                ? String(result.id)
                : args?.where?.id
                ? String(args.where.id)
                : null,
              label: pickLabelFromObject(target),
              beforeRecord: sanitizeForLog(target),
              changes: [],
            });
          } else if (operation === "deleteMany") {
            const count =
              typeof result?.count === "number" ? result.count : beforeRecords.length;
            if (count > 0 || beforeRecords.length > 0) {
              const first = beforeRecords[0] || null;
              let label = pickLabelFromObject(beforeRecords);
              if (label && count > 1 && !String(label).includes("(+")) {
                label = `${label} (+${count - 1} more)`;
              }
              ctx.events.push({
                model,
                operation: "DELETE",
                entityId: first?.id ? String(first.id) : null,
                label,
                count,
                beforeRecord: sanitizeForLog(first),
                changes: [],
              });
            }
          }
        } catch {
          // Never fail an application query due to activity tracking metadata capture
        }

        return result;
      },
    },
  },
});

// Proxy to seamlessly support both flipkart* and flipcart* model access
// ensuring 100% compatibility both before and after `prisma generate`
const prisma = new Proxy(extendedPrisma, {
  get(target, prop, receiver) {
    if (prop in target) {
      return Reflect.get(target, prop, receiver);
    }
    if (typeof prop === "string") {
      if (prop.startsWith("flipkart")) {
        const altProp = prop.replace(/^flipkart/, "flipcart");
        if (altProp in target) {
          return Reflect.get(target, altProp, receiver);
        }
      }
      if (prop.startsWith("flipcart")) {
        const altProp = prop.replace(/^flipcart/, "flipkart");
        if (altProp in target) {
          return Reflect.get(target, altProp, receiver);
        }
      }
    }
    return Reflect.get(target, prop, receiver);
  },
});

export default prisma;
