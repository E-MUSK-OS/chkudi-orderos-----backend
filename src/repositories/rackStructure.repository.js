import prisma from "../config/prisma.js";
import { getIO } from "../socket/socket.js";

const toNum = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

const normalizeRackKey = (val) => String(val || "").trim().toLowerCase();

const emitRackMasterSync = (userId, payload = {}) => {
  try {
    const eventPayload = {
      ...payload,
      field: "rackaddress",
      timestamp: Date.now(),
    };
    if (userId) {
      getIO().to(`user:${userId}`).emit("setting_masters:updated", eventPayload);
    } else {
      getIO().emit("setting_masters:updated", eventPayload);
    }
  } catch (err) {
    console.debug("[RackStructure] Socket emit skipped:", err?.message);
  }
};

async function removeSettingMasterRackOptions(userId, rackAddresses = []) {
  const cleaned = Array.from(
    new Set(
      (Array.isArray(rackAddresses) ? rackAddresses : [rackAddresses])
        .map((v) => String(v || "").trim())
        .filter(Boolean)
    )
  );
  if (!cleaned.length) return;

  try {
    const orConditions = cleaned.flatMap((addr) => [
      { value: { equals: addr, mode: "insensitive" } },
      { label: { equals: addr, mode: "insensitive" } },
    ]);
    await prisma.dropdownOption.deleteMany({
      where: {
        userId,
        field: { in: ["rackaddress", "rack"], mode: "insensitive" },
        OR: orConditions,
      },
    });
  } catch (err) {
    console.debug("[RackStructure] SettingMasters delete sync skipped:", err?.message);
  }
}

/**
 * Keep RackStructure and SettingMasters DropdownOption ("rackaddress") in two-way sync:
 * 1. Remove stale DropdownOptions whose RackStructure was soft-deleted (isDeleted: true).
 * 2. Create RackStructure rows (capacity 0) for active DropdownOptions missing from RackStructure.
 * 3. Create DropdownOptions for active RackStructure rows missing from SettingMasters.
 */
export async function syncSettingMasterRacks(userId) {
  const [masterRacks, allRackStructures] = await Promise.all([
    prisma.dropdownOption.findMany({
      where: {
        userId,
        field: { in: ["rackaddress", "rack"], mode: "insensitive" },
      },
      select: { id: true, value: true, label: true, isActive: true },
    }),
    prisma.rackStructure.findMany({
      where: { userId },
      select: { id: true, rackAddress: true, code: true, isDeleted: true },
    }),
  ]);

  const activeRackKeys = new Set();
  const deletedRackKeys = new Set();
  let maxCode = 0;

  for (const r of allRackStructures) {
    maxCode = Math.max(maxCode, Number(r.code) || 0);
    const key = normalizeRackKey(r.rackAddress);
    if (!key) continue;
    if (r.isDeleted) {
      deletedRackKeys.add(key);
    } else {
      activeRackKeys.add(key);
    }
  }

  // 1. Clean up stale DropdownOptions that were deleted in RackStructure
  const staleOptionIds = [];
  const activeMasterKeys = new Set();
  for (const opt of masterRacks) {
    if (opt.label === "__DELETED__") continue;
    const addr = String(opt.value || opt.label || "").trim();
    const key = normalizeRackKey(addr);
    if (!key) continue;

    if (deletedRackKeys.has(key) && !activeRackKeys.has(key)) {
      staleOptionIds.push(opt.id);
    } else if (opt.isActive !== false) {
      activeMasterKeys.add(key);
    }
  }

  if (staleOptionIds.length > 0) {
    await prisma.dropdownOption.deleteMany({
      where: { id: { in: staleOptionIds } },
    });
  }

  // 2. Create RackStructure for active SettingMasters options not in RackStructure
  const toCreateRacks = [];
  for (const opt of masterRacks) {
    if (opt.label === "__DELETED__" || opt.isActive === false) continue;
    const rackAddress = String(opt.value || opt.label || "").trim();
    const key = normalizeRackKey(rackAddress);
    if (!key || activeRackKeys.has(key) || deletedRackKeys.has(key)) continue;

    activeRackKeys.add(key);
    maxCode += 1;
    toCreateRacks.push({
      userId,
      code: maxCode,
      rackAddress,
      capacity: 0,
    });
  }

  if (toCreateRacks.length > 0) {
    await prisma.rackStructure.createMany({
      data: toCreateRacks,
    });
  }

  // 3. Create DropdownOption for active RackStructure rows missing from SettingMasters
  for (const r of allRackStructures) {
    if (r.isDeleted) continue;
    const addr = String(r.rackAddress || "").trim();
    const key = normalizeRackKey(addr);
    if (!key || activeMasterKeys.has(key)) continue;
    activeMasterKeys.add(key);
    await ensureSettingMasterRackOption(userId, addr);
  }
}

/**
 * Ensure a rack exists in SettingMasters DropdownOption ("rackaddress") so both stay in sync.
 */
async function ensureSettingMasterRackOption(userId, rackAddress) {
  const trimmed = String(rackAddress || "").trim();
  if (!trimmed) return;
  try {
    const existing = await prisma.dropdownOption.findFirst({
      where: {
        userId,
        field: { in: ["rackaddress", "rack"] },
        value: { equals: trimmed, mode: "insensitive" },
      },
    });
    if (!existing) {
      await prisma.dropdownOption.create({
        data: {
          userId,
          field: "rackaddress",
          value: trimmed,
          label: trimmed,
          isActive: true,
        },
      });
    } else if (!existing.isActive) {
      await prisma.dropdownOption.update({
        where: { id: existing.id },
        data: { isActive: true },
      });
    }
  } catch (err) {
    // Non-fatal: do not block RackStructure operation if DropdownOption unique constraint races
    console.debug("[RackStructure] SettingMasters sync skipped:", err?.message);
  }
}

/**
 * Aggregate stored units from ProductInventory grouped by effective rackAddress.
 */
async function getStoredUnitsByRackMap(userId) {
  const inventories = await prisma.productInventory.findMany({
    where: { userId },
    select: {
      availableStock: true,
      productVariant: {
        select: {
          rackAddress: true,
          product: {
            select: {
              rackAddress: true,
            },
          },
        },
      },
    },
  });

  const map = new Map();
  for (const inv of inventories) {
    const rawRack =
      inv.productVariant?.rackAddress ||
      inv.productVariant?.product?.rackAddress ||
      "";
    const key = normalizeRackKey(rawRack);
    if (!key) continue;
    const qty = Number(inv.availableStock) || 0;
    map.set(key, (map.get(key) || 0) + qty);
  }
  return map;
}

export async function getNextRackStructureCode(userId) {
  const agg = await prisma.rackStructure.aggregate({
    where: { userId },
    _max: { code: true },
  });
  return (agg._max?.code ?? 0) + 1;
}

export async function listRackStructures(
  userId,
  { search = "", page = 1, limit = 10 } = {}
) {
  await syncSettingMasterRacks(userId);

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const skip = (safePage - 1) * safeLimit;
  const trimmed = String(search || "").trim();

  const baseWhere = { userId, isDeleted: false };
  const where = {
    ...baseWhere,
    ...(trimmed
      ? {
          OR: [
            { rackAddress: { contains: trimmed, mode: "insensitive" } },
            ...(Number.isInteger(Number(trimmed)) ? [{ code: Number(trimmed) }] : []),
          ],
        }
      : {}),
  };

  const [items, total, allActiveRacks, storedMap] = await Promise.all([
    prisma.rackStructure.findMany({
      where,
      orderBy: [{ rackAddress: "asc" }, { code: "asc" }],
      skip,
      take: safeLimit,
    }),
    prisma.rackStructure.count({ where }),
    prisma.rackStructure.findMany({
      where: baseWhere,
      select: { rackAddress: true, capacity: true },
    }),
    getStoredUnitsByRackMap(userId),
  ]);

  const enrichedItems = items.map((item) => {
    const storedUnits = storedMap.get(normalizeRackKey(item.rackAddress)) || 0;
    const capacity = Number(item.capacity) || 0;
    return {
      ...item,
      capacity,
      storedUnits,
      freeSpace: capacity - storedUnits,
    };
  });

  let totalCapacity = 0;
  let totalStoredUnits = 0;
  for (const r of allActiveRacks) {
    const cap = Number(r.capacity) || 0;
    const stored = storedMap.get(normalizeRackKey(r.rackAddress)) || 0;
    totalCapacity += cap;
    totalStoredUnits += stored;
  }

  return {
    items: enrichedItems,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    summary: {
      totalRacks: allActiveRacks.length,
      totalCapacity,
      totalStoredUnits,
      totalFreeSpace: totalCapacity - totalStoredUnits,
    },
  };
}

export async function createRackStructure(userId, payload) {
  const rackAddress = String(payload?.rackAddress || "").trim();
  const capacity = Math.max(0, toNum(payload?.capacity, 0));

  const existing = await prisma.rackStructure.findFirst({
    where: {
      userId,
      isDeleted: false,
      rackAddress: { equals: rackAddress, mode: "insensitive" },
    },
  });

  if (existing) {
    const err = new Error(`Rack address "${rackAddress}" already exists.`);
    err.statusCode = 409;
    throw err;
  }

  const softDeleted = await prisma.rackStructure.findFirst({
    where: {
      userId,
      isDeleted: true,
      rackAddress: { equals: rackAddress, mode: "insensitive" },
    },
  });

  let created;
  if (softDeleted) {
    created = await prisma.rackStructure.update({
      where: { id: softDeleted.id },
      data: {
        rackAddress,
        capacity,
        isDeleted: false,
      },
    });
  } else {
    const nextCode = await getNextRackStructureCode(userId);
    created = await prisma.rackStructure.create({
      data: {
        userId,
        code: nextCode,
        rackAddress,
        capacity,
      },
    });
  }

  await ensureSettingMasterRackOption(userId, rackAddress);
  emitRackMasterSync(userId, { action: "create", value: rackAddress });

  const storedMap = await getStoredUnitsByRackMap(userId);
  const storedUnits = storedMap.get(normalizeRackKey(created.rackAddress)) || 0;

  return {
    ...created,
    storedUnits,
    freeSpace: created.capacity - storedUnits,
  };
}

export async function updateRackStructure(userId, id, payload) {
  const existing = await prisma.rackStructure.findFirst({
    where: { id, userId, isDeleted: false },
  });
  if (!existing) return null;

  const rackAddress =
    payload?.rackAddress !== undefined
      ? String(payload.rackAddress || "").trim()
      : existing.rackAddress;
  const capacity =
    payload?.capacity !== undefined
      ? Math.max(0, toNum(payload.capacity, 0))
      : existing.capacity;

  if (normalizeRackKey(rackAddress) !== normalizeRackKey(existing.rackAddress)) {
    const duplicate = await prisma.rackStructure.findFirst({
      where: {
        userId,
        isDeleted: false,
        id: { not: id },
        rackAddress: { equals: rackAddress, mode: "insensitive" },
      },
    });
    if (duplicate) {
      const err = new Error(`Rack address "${rackAddress}" already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  const updated = await prisma.rackStructure.update({
    where: { id },
    data: {
      rackAddress,
      capacity,
    },
  });

  if (existing.rackAddress !== rackAddress) {
    await removeSettingMasterRackOptions(userId, [existing.rackAddress]);
  }
  await ensureSettingMasterRackOption(userId, rackAddress);
  emitRackMasterSync(userId, {
    action: "update",
    oldValue: existing.rackAddress,
    newValue: rackAddress,
  });

  const storedMap = await getStoredUnitsByRackMap(userId);
  const storedUnits = storedMap.get(normalizeRackKey(updated.rackAddress)) || 0;

  return {
    ...updated,
    storedUnits,
    freeSpace: updated.capacity - storedUnits,
  };
}

export async function deleteRackStructure(userId, id) {
  const existing = await prisma.rackStructure.findFirst({
    where: { id, userId, isDeleted: false },
  });
  if (!existing) return null;

  const deleted = await prisma.rackStructure.update({
    where: { id },
    data: { isDeleted: true },
  });

  await removeSettingMasterRackOptions(userId, [existing.rackAddress]);
  emitRackMasterSync(userId, { action: "delete", value: existing.rackAddress });

  return deleted;
}

export async function bulkDeleteRackStructures(userId, ids = []) {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );

  if (!cleanIds.length) {
    return { deletedCount: 0 };
  }

  const toDelete = await prisma.rackStructure.findMany({
    where: {
      userId,
      isDeleted: false,
      id: { in: cleanIds },
    },
    select: { id: true, rackAddress: true },
  });

  if (!toDelete.length) {
    return { deletedCount: 0 };
  }

  const result = await prisma.rackStructure.updateMany({
    where: {
      userId,
      isDeleted: false,
      id: { in: toDelete.map((r) => r.id) },
    },
    data: { isDeleted: true },
  });

  await removeSettingMasterRackOptions(
    userId,
    toDelete.map((r) => r.rackAddress)
  );
  emitRackMasterSync(userId, { action: "delete" });

  return { deletedCount: result.count };
}

export async function upsertRackStructureFromSettingMaster(userId, rackAddress) {
  const trimmed = String(rackAddress || "").trim();
  if (!trimmed) return null;

  const active = await prisma.rackStructure.findFirst({
    where: {
      userId,
      isDeleted: false,
      rackAddress: { equals: trimmed, mode: "insensitive" },
    },
  });
  if (active) return active;

  const softDeleted = await prisma.rackStructure.findFirst({
    where: {
      userId,
      isDeleted: true,
      rackAddress: { equals: trimmed, mode: "insensitive" },
    },
  });
  if (softDeleted) {
    return prisma.rackStructure.update({
      where: { id: softDeleted.id },
      data: { rackAddress: trimmed, isDeleted: false },
    });
  }

  const nextCode = await getNextRackStructureCode(userId);
  return prisma.rackStructure.create({
    data: {
      userId,
      code: nextCode,
      rackAddress: trimmed,
      capacity: 0,
    },
  });
}

export async function renameRackStructureFromSettingMaster(
  userId,
  oldRackAddress,
  newRackAddress
) {
  const oldTrimmed = String(oldRackAddress || "").trim();
  const newTrimmed = String(newRackAddress || "").trim();
  if (!newTrimmed) return null;

  if (!oldTrimmed || normalizeRackKey(oldTrimmed) === normalizeRackKey(newTrimmed)) {
    const existing = await prisma.rackStructure.findFirst({
      where: {
        userId,
        isDeleted: false,
        rackAddress: { equals: newTrimmed, mode: "insensitive" },
      },
    });
    if (existing) {
      if (existing.rackAddress !== newTrimmed) {
        return prisma.rackStructure.update({
          where: { id: existing.id },
          data: { rackAddress: newTrimmed },
        });
      }
      return existing;
    }
    return upsertRackStructureFromSettingMaster(userId, newTrimmed);
  }

  const oldRow = await prisma.rackStructure.findFirst({
    where: {
      userId,
      isDeleted: false,
      rackAddress: { equals: oldTrimmed, mode: "insensitive" },
    },
  });

  const targetRow = await prisma.rackStructure.findFirst({
    where: {
      userId,
      isDeleted: false,
      rackAddress: { equals: newTrimmed, mode: "insensitive" },
    },
  });

  if (oldRow && !targetRow) {
    return prisma.rackStructure.update({
      where: { id: oldRow.id },
      data: { rackAddress: newTrimmed },
    });
  }

  if (oldRow && targetRow && oldRow.id !== targetRow.id) {
    await prisma.rackStructure.update({
      where: { id: oldRow.id },
      data: { isDeleted: true },
    });
    return targetRow;
  }

  return upsertRackStructureFromSettingMaster(userId, newTrimmed);
}

export async function deleteRackStructureFromSettingMaster(userId, rackAddresses = []) {
  const cleaned = Array.from(
    new Set(
      (Array.isArray(rackAddresses) ? rackAddresses : [rackAddresses])
        .map((v) => String(v || "").trim())
        .filter(Boolean)
    )
  );
  if (!cleaned.length) return { deletedCount: 0 };

  const result = await prisma.rackStructure.updateMany({
    where: {
      userId,
      isDeleted: false,
      OR: cleaned.map((addr) => ({
        rackAddress: { equals: addr, mode: "insensitive" },
      })),
    },
    data: { isDeleted: true },
  });

  return { deletedCount: result.count };
}

export async function bulkImportRackStructures(userId, rows = []) {
  await syncSettingMasterRacks(userId);

  const existingRacks = await prisma.rackStructure.findMany({
    where: { userId, isDeleted: false },
  });

  const existingMap = new Map(
    existingRacks.map((r) => [normalizeRackKey(r.rackAddress), r])
  );
  let nextCode = await getNextRackStructureCode(userId);

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    const rackAddress = String(row.rackAddress || "").trim();
    if (!rackAddress) {
      skippedCount += 1;
      continue;
    }

    const capacity = Math.max(0, toNum(row.capacity, 0));
    const key = normalizeRackKey(rackAddress);
    const existing = existingMap.get(key);

    if (existing) {
      await prisma.rackStructure.update({
        where: { id: existing.id },
        data: { capacity },
      });
      existing.capacity = capacity;
      updatedCount += 1;
    } else {
      const created = await prisma.rackStructure.create({
        data: {
          userId,
          code: nextCode,
          rackAddress,
          capacity,
        },
      });
      nextCode += 1;
      existingMap.set(key, created);
      await ensureSettingMasterRackOption(userId, rackAddress);
      createdCount += 1;
    }
  }

  return {
    createdCount,
    updatedCount,
    skippedCount,
    totalProcessed: createdCount + updatedCount,
  };
}
