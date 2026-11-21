import { PrismaClient } from "@prisma/client";

const basePrisma = new PrismaClient({
  log: ["query", "error", "warn"],
});

// Proxy to seamlessly support both flipkart* and flipcart* model access
// ensuring 100% compatibility both before and after `prisma generate`
const prisma = new Proxy(basePrisma, {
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
