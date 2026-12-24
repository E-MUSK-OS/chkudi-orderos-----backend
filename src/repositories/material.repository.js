import prisma from "../config/prisma.js";

// ======================================================
// Count Materials By User
// ======================================================

export const countMaterialsByUserId = async (userId) => {
  return await prisma.material.count({
    where: {
      userId,
    },
  });
};

// ======================================================
// Helper: Generate Cartesian Combinations of Attributes
// ======================================================

function generateCartesianCombinations(attributesWithParts) {
  const activeAttrs = attributesWithParts.filter(
    (a) => a.materialAttributeId && Array.isArray(a.parts) && a.parts.length > 0
  );

  if (activeAttrs.length === 0) {
    return [];
  }

  let combinations = [[]];
  for (const attr of activeAttrs) {
    const nextCombos = [];
    for (const combo of combinations) {
      for (const val of attr.parts) {
        nextCombos.push([
          ...combo,
          {
            materialAttributeId: attr.materialAttributeId,
            attributeName: attr.attributeName,
            attributeValue: val,
          },
        ]);
      }
    }
    combinations = nextCombos;
  }

  return combinations;
}

// ======================================================
// Create Material
// ======================================================

export const createMaterial = async (data) => {
  const { attributes = [], ...materialData } = data;
  const updateData = { ...materialData };
  if (Array.isArray(materialData.colors)) {
    updateData.colors = materialData.colors;
  }
  if (materialData.marketplace !== undefined) {
    updateData.marketplace = Array.isArray(materialData.marketplace)
      ? materialData.marketplace.join(", ")
      : String(materialData.marketplace || "All");
  }

  return await prisma.$transaction(
    async (tx) => {
      // Create Material
      const material = await tx.material.create({
        data: updateData,
      });

      // Create Material Attributes
      let createdAttributes = [];
      const validAttributes = attributes.filter(
        (attribute) => attribute.attributeName && attribute.attributeName.trim()
      );

      if (validAttributes.length > 0) {
        await tx.materialAttribute.createMany({
          data: validAttributes.map((attribute) => ({
            materialId: material.id,
            attributeName: attribute.attributeName.trim(),
          })),
          skipDuplicates: true,
        });

        createdAttributes = await tx.materialAttribute.findMany({
          where: {
            materialId: material.id,
          },
        });
      }

      // If attributes have attributeValue, create initial variant(s)
      const hasValues = attributes.some((a) => a.attributeValue && a.attributeValue.trim());
      if (hasValues && createdAttributes.length > 0) {
        const parsedAttrs = attributes.map((attr) => {
          const matched = createdAttributes.find(
            (ca) => ca.attributeName.toLowerCase() === attr.attributeName.trim().toLowerCase()
          );
          const raw = attr.attributeValue ? String(attr.attributeValue).trim() : "";
          const parts = raw
            ? raw
                .split(",")
                .map((s) => s.trim())
                .filter((s) => s.length > 0)
            : [];
          return {
            materialAttributeId: matched ? matched.id : null,
            attributeName: attr.attributeName,
            parts,
          };
        });

        const combinations = generateCartesianCombinations(parsedAttrs);

        if (combinations.length > 0) {
          await Promise.all(
            combinations.map(async (combo) => {
              const skuParts = combo
                .filter((va) => (va.attributeName || "").toLowerCase() !== "gender")
                .map((va) => va.attributeValue)
                .filter(Boolean);
              const autoVariantSku =
                skuParts.length > 0 ? `${material.masterSku}-${skuParts.join("-")}` : material.masterSku;

              const variant = await tx.materialVariant.create({
                data: {
                  materialId: material.id,
                  variantSku: autoVariantSku,
                  asin: material.asin,
                  rackAddress: material.rackAddress,
                  isActive: material.isActive,
                },
              });

              await tx.materialVariantAttribute.createMany({
                data: combo.map((va) => ({
                  materialVariantId: variant.id,
                  materialAttributeId: va.materialAttributeId,
                  attributeValue: va.attributeValue,
                })),
              });
            })
          );
        } else {
          const baseVariant = await tx.materialVariant.create({
            data: {
              materialId: material.id,
              variantSku: material.masterSku,
              asin: material.asin,
              rackAddress: material.rackAddress,
              isActive: material.isActive,
            },
          });
          const validAttrsToLink = parsedAttrs
            .filter((a) => a.materialAttributeId && a.parts.length > 0)
            .map((a) => ({
              materialVariantId: baseVariant.id,
              materialAttributeId: a.materialAttributeId,
              attributeValue: a.parts[0],
            }));
          if (validAttrsToLink.length > 0) {
            await tx.materialVariantAttribute.createMany({
              data: validAttrsToLink,
            });
          }
        }
      }

      // Return Material With Attributes and Variants
      return await tx.material.findUnique({
        where: {
          id: material.id,
        },
        include: {
          attributes: true,
          variants: {
            include: {
              attributes: {
                include: {
                  materialAttribute: true,
                },
              },
            },
          },
        },
      });
    },
    {
      maxWait: 15000,
      timeout: 60000,
    }
  );
};

// ======================================================
// Get All Materials
// ======================================================

export const getMaterialsByUserId = async (userId) => {
  return await prisma.material.findMany({
    where: {
      userId,
    },
    include: {
      attributes: true,
      variants: {
        include: {
          attributes: {
            include: {
              materialAttribute: true,
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

// ======================================================
// Get Material By Id
// ======================================================

export const getMaterialById = async (id, userId) => {
  return await prisma.material.findFirst({
    where: {
      id,
      userId,
    },
    include: {
      attributes: true,
      variants: {
        include: {
          attributes: {
            include: {
              materialAttribute: true,
            },
          },
        },
      },
    },
  });
};

// ======================================================
// Find Material By Master SKU
// ======================================================

export const findMaterialByMasterSku = async (masterSku, userId) => {
  return await prisma.material.findFirst({
    where: {
      masterSku,
      userId,
    },
  });
};

export const findMaterialBySkuOrMasterSku = async (sku, masterSku, userId) => {
  // Prefer exact sku match so multiple SKUs under the same masterSku do not overwrite one another.
  if (sku) {
    const byExactSku = await prisma.material.findFirst({
      where: {
        userId,
        sku: { equals: sku, mode: "insensitive" },
      },
    });
    if (byExactSku) return byExactSku;

    // Fall back to legacy materials that have no distinct variant sku set.
    const byLegacyMaster = await prisma.material.findFirst({
      where: {
        userId,
        masterSku: { equals: sku, mode: "insensitive" },
        OR: [{ sku: null }, { sku: "" }],
      },
    });
    if (byLegacyMaster) return byLegacyMaster;
  }

  if (masterSku && (!sku || masterSku.toLowerCase() === sku.toLowerCase())) {
    return await prisma.material.findFirst({
      where: {
        userId,
        masterSku: { equals: masterSku, mode: "insensitive" },
      },
    });
  }

  return null;
};

// ======================================================
// Update Material
// ======================================================

export const updateMaterial = async (id, data) => {
  const { attributes = [], ...materialData } = data;
  const updateData = { ...materialData };
  if (Array.isArray(materialData.colors)) {
    updateData.colors = { set: materialData.colors };
  }
  if (materialData.marketplace !== undefined) {
    updateData.marketplace = Array.isArray(materialData.marketplace)
      ? materialData.marketplace.join(", ")
      : String(materialData.marketplace || "All");
  }

  return await prisma.$transaction(
    async (tx) => {
      // Update Material
      await tx.material.update({
        where: { id },
        data: updateData,
      });

      // Existing Attributes
      const existingAttributes = await tx.materialAttribute.findMany({
        where: { materialId: id },
      });

      for (const attribute of attributes) {
        if (!attribute.id && attribute.attributeName) {
          const matched = existingAttributes.find(
            (ea) => ea.attributeName.trim().toLowerCase() === attribute.attributeName.trim().toLowerCase()
          );
          if (matched) {
            attribute.id = matched.id;
          }
        }
      }

      const existingIds = existingAttributes.map((item) => item.id);
      const incomingIds = attributes.filter((item) => item.id).map((item) => item.id);

      if (Array.isArray(data.attributes)) {
        const deleteAttrIds = existingIds.filter((eid) => !incomingIds.includes(eid));
        if (deleteAttrIds.length > 0) {
          await tx.materialAttribute.deleteMany({
            where: {
              id: { in: deleteAttrIds },
              materialId: id,
            },
          });
        }
      }

      const attributesToUpdate = attributes.filter((a) => a.id);
      if (attributesToUpdate.length > 0) {
        await Promise.all(
          attributesToUpdate.map((attribute) =>
            tx.materialAttribute.updateMany({
              where: {
                id: attribute.id,
                materialId: id,
              },
              data: {
                attributeName: attribute.attributeName.trim(),
              },
            })
          )
        );
      }

      // Create new attributes
      const newAttributes = attributes.filter((item) => !item.id && item.attributeName?.trim());
      if (newAttributes.length > 0) {
        await tx.materialAttribute.createMany({
          data: newAttributes.map((attr) => ({
            materialId: id,
            attributeName: attr.attributeName.trim(),
          })),
          skipDuplicates: true,
        });
      }

      // Sync MaterialVariant SKUs from attributes (update existing in-place, create extras, remove deleted)
      if (Array.isArray(data.attributes)) {
        const allAttrs = await tx.materialAttribute.findMany({
          where: { materialId: id },
        });
        const currentMat = await tx.material.findUnique({
          where: { id },
          select: {
            masterSku: true,
            asin: true,
            rackAddress: true,
            isActive: true,
          },
        });
        const existingVariants = await tx.materialVariant.findMany({
          where: { materialId: id },
          select: { id: true, variantSku: true },
        });
        const existingSkuMap = new Map(
          existingVariants.map((v) => [String(v.variantSku || "").trim().toLowerCase(), v])
        );
        const consumedVariantIds = new Set();

        const parsedAttrs = attributes.map((attr) => {
          const matched = allAttrs.find(
            (ca) =>
              ca.attributeName.toLowerCase() ===
              String(attr.attributeName || "").trim().toLowerCase()
          );
          const raw = attr.attributeValue ? String(attr.attributeValue).trim() : "";
          const parts = raw
            ? raw
                .split(",")
                .map((s) => s.trim())
                .filter((s) => s.length > 0)
            : [];
          return {
            materialAttributeId: matched ? matched.id : null,
            attributeName: attr.attributeName,
            parts,
          };
        });

        const combinations = generateCartesianCombinations(parsedAttrs);
        if (combinations.length > 0 && currentMat) {
          const masterLower = String(currentMat.masterSku || "").trim().toLowerCase();
          const targetCombos = combinations.map((combo) => {
            const skuParts = combo
              .filter((va) => (va.attributeName || "").toLowerCase() !== "gender")
              .map((va) => va.attributeValue)
              .filter(Boolean);
            const autoVariantSku =
              skuParts.length > 0
                ? `${currentMat.masterSku}-${skuParts.join("-")}`
                : currentMat.masterSku;
            return {
              combo,
              autoVariantSku,
              lowerSku: autoVariantSku.toLowerCase(),
            };
          });

          // Pass 1: Keep exact-SKU matches and ensure their attributes are up to date
          const pendingCombos = [];
          for (const item of targetCombos) {
            const exact = existingSkuMap.get(item.lowerSku);
            if (exact) {
              consumedVariantIds.add(exact.id);
              await tx.materialVariantAttribute.deleteMany({
                where: { materialVariantId: exact.id },
              });
              await tx.materialVariantAttribute.createMany({
                data: item.combo.map((va) => ({
                  materialVariantId: exact.id,
                  materialAttributeId: va.materialAttributeId,
                  attributeValue: va.attributeValue,
                })),
              });
            } else {
              pendingCombos.push(item);
            }
          }

          // Pass 2: Update existing unconsumed prefix/extension/base variants in-place
          const remainingToCreate = [];
          for (const item of pendingCombos) {
            const candidates = existingVariants
              .filter((v) => {
                if (consumedVariantIds.has(v.id)) return false;
                const oldLower = String(v.variantSku || "").trim().toLowerCase();
                return (
                  oldLower === masterLower ||
                  item.lowerSku.startsWith(`${oldLower}-`) ||
                  oldLower.startsWith(`${item.lowerSku}-`)
                );
              })
              .sort(
                (a, b) =>
                  String(b.variantSku || "").length - String(a.variantSku || "").length
              );

            const reusable = candidates[0];
            if (reusable) {
              consumedVariantIds.add(reusable.id);
              existingSkuMap.delete(String(reusable.variantSku || "").trim().toLowerCase());
              existingSkuMap.set(item.lowerSku, { ...reusable, variantSku: item.autoVariantSku });

              await tx.materialVariant.update({
                where: { id: reusable.id },
                data: { variantSku: item.autoVariantSku },
              });
              await tx.materialVariantAttribute.deleteMany({
                where: { materialVariantId: reusable.id },
              });
              await tx.materialVariantAttribute.createMany({
                data: item.combo.map((va) => ({
                  materialVariantId: reusable.id,
                  materialAttributeId: va.materialAttributeId,
                  attributeValue: va.attributeValue,
                })),
              });
            } else {
              remainingToCreate.push(item);
            }
          }

          // Pass 3: Create only genuinely new extra combinations
          for (const item of remainingToCreate) {
            if (existingSkuMap.has(item.lowerSku)) continue;
            existingSkuMap.set(item.lowerSku, { id: "new", variantSku: item.autoVariantSku });

            const variant = await tx.materialVariant.create({
              data: {
                materialId: id,
                variantSku: item.autoVariantSku,
                asin: currentMat.asin,
                rackAddress: currentMat.rackAddress,
                isActive: currentMat.isActive,
              },
            });

            await tx.materialVariantAttribute.createMany({
              data: item.combo.map((va) => ({
                materialVariantId: variant.id,
                materialAttributeId: va.materialAttributeId,
                attributeValue: va.attributeValue,
              })),
            });
          }

          // Pass 4: Remove obsolete variants that are no longer in target combinations
          const obsoleteIds = existingVariants
            .filter((v) => !consumedVariantIds.has(v.id))
            .map((v) => v.id);
          if (obsoleteIds.length > 0) {
            await tx.materialVariant.deleteMany({
              where: { id: { in: obsoleteIds }, materialId: id },
            });
          }
        } else if (combinations.length === 0 && currentMat && existingVariants.length > 0) {
          // All attribute values were removed: keep/revert one base variant to masterSku and delete extras
          const base =
            existingVariants.find(
              (v) =>
                String(v.variantSku || "").trim().toLowerCase() ===
                String(currentMat.masterSku || "").trim().toLowerCase()
            ) || existingVariants[0];
          await tx.materialVariant.update({
            where: { id: base.id },
            data: { variantSku: currentMat.masterSku },
          });
          await tx.materialVariantAttribute.deleteMany({
            where: { materialVariantId: base.id },
          });
          const extraIds = existingVariants
            .filter((v) => v.id !== base.id)
            .map((v) => v.id);
          if (extraIds.length > 0) {
            await tx.materialVariant.deleteMany({
              where: { id: { in: extraIds }, materialId: id },
            });
          }
        }
      }

      return await tx.material.findUnique({
        where: { id },
        include: {
          attributes: true,
          variants: {
            include: {
              attributes: {
                include: {
                  materialAttribute: true,
                },
              },
            },
          },
        },
      });
    },
    {
      maxWait: 15000,
      timeout: 60000,
    }
  );
};

// ======================================================
// Delete Material
// ======================================================

export const deleteMaterial = async (id, userId) => {
  return await prisma.material.deleteMany({
    where: {
      id,
      userId,
    },
  });
};

// ======================================================
// Update Material Status
// ======================================================

export const updateMaterialStatus = async (id, isActive) => {
  return await prisma.material.update({
    where: {
      id,
    },
    data: {
      isActive,
    },
  });
};

// ======================================================
// Get Material Stats
// ======================================================

export const getMaterialStats = async (userId) => {
  const totalMaterials = await prisma.material.count({
    where: {
      userId,
    },
  });

  const activeMaterials = await prisma.material.count({
    where: {
      userId,
      isActive: true,
    },
  });

  const inactiveMaterials = await prisma.material.count({
    where: {
      userId,
      isActive: false,
    },
  });

  return {
    totalMaterials,
    activeMaterials,
    inactiveMaterials,
  };
};

// ======================================================
// Find Material By ASIN
// ======================================================

export const findMaterialByAsin = async (asin, userId) => {
  if (!asin) return null;
  return await prisma.material.findFirst({
    where: {
      asin,
      userId,
    },
  });
};

// ======================================================
// Find Material By Name
// ======================================================

export const findMaterialByName = async (materialName, userId) => {
  return await prisma.material.findFirst({
    where: {
      materialName,
      userId,
    },
  });
};

// ======================================================
// Dropdown Option Repository
// ======================================================

import { upsertUniqueDropdownOption } from "../services/settingMasters.service.js";

export const upsertDropdownOption = async (userId, { field, value, label, respectDeleted = true, emitSync = false }) => {
  return await upsertUniqueDropdownOption(userId, {
    field,
    value,
    label,
    respectDeleted,
    emitSync,
  });
};

export const getDropdownOptionsByUserId = async (userId) => {
  return await prisma.dropdownOption.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
};

export const getPartiesByUserId = async (userId) => {
  try {
    return await prisma.party.findMany({
      where: { userId },
      select: { partyName: true },
      orderBy: { partyName: "asc" },
    });
  } catch (err) {
    return [];
  }
};

