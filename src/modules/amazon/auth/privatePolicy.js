export function assertApproved(userId, sellerId) {
  const bindings = (process.env.AMAZON_PRIVATE_SELLERS || "").split(",").map(v => v.trim());
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(userId || "") ||
      !/^[A-Z0-9]{5,32}$/.test(sellerId || "") ||
      !bindings.includes(userId + ":" + sellerId)) {
    throw new Error("Amazon private seller binding denied.");
  }
}
