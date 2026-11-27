import prisma from "../config/prisma.js";

// ======================================================
// Count Products By User
// ======================================================

export const countProductsByUserId = async (userId) => {
  return await prisma.product.count({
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
    (a) =>
      a.productAttributeId &&
      Array.isArray(a.parts) &&
      a.parts.length > 0 &&
      !["gender", "marketplace"].includes((a.attributeName || "").toLowerCase().trim())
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
            productAttributeId: attr.productAttributeId,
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
// Create Product
// ======================================================

export const createProduct = async (data) => {
  const { attributes = [], warehouseStocks, ...productData } = data;
  void warehouseStocks;
  const updateData = { ...productData };
  if (Array.isArray(productData.colors)) {
    updateData.colors = productData.colors;
  }
  if (productData.marketplace !== undefined) {
    updateData.marketplace = Array.isArray(productData.marketplace)
      ? productData.marketplace.join(", ")
      : String(productData.marketplace || "All");
  }
  if (productData.gender !== undefined) {
    updateData.gender = Array.isArray(productData.gender)
      ? productData.gender.join(", ")
      : String(productData.gender || "");
  }

  return await prisma.$transaction(
    async (tx) => {
    // Create Product
    const product = await tx.product.create({
      data: updateData,
    });

    // Create Product Attributes
    let createdAttributes = [];
    const validAttributes = attributes.filter(
      (attribute) => attribute.attributeName && attribute.attributeName.trim()
    );

    if (validAttributes.length > 0) {
      await tx.productAttribute.createMany({
        data: validAttributes.map((attribute) => ({
          productId: product.id,
          userId: product.userId,
          attributeName: attribute.attributeName.trim(),
        })),
        skipDuplicates: true,
      });

      createdAttributes = await tx.productAttribute.findMany({
        where: {
          productId: product.id,
          userId: product.userId,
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
          productAttributeId: matched ? matched.id : null,
          attributeName: attr.attributeName,
          parts,
        };
      });

      const combinations = generateCartesianCombinations(parsedAttrs);

      if (combinations.length > 0) {
        const usedSkus = new Set();
        const nonComboAttrs = parsedAttrs
          .filter(
            (a) =>
              a.productAttributeId &&
              Array.isArray(a.parts) &&
              a.parts.length > 0 &&
              ["gender", "marketplace"].includes((a.attributeName || "").toLowerCase().trim())
          )
          .map((a) => ({
            productAttributeId: a.productAttributeId,
            attributeValue: a.parts.join(", "),
          }));

        for (const combo of combinations) {
          const skuParts = combo
            .filter((va) => (va.attributeName || "").toLowerCase() !== "gender")
            .map((va) => va.attributeValue)
            .filter(Boolean);
          const autoVariantSku =
            skuParts.length > 0 && product.masterSku
              ? `${product.masterSku}-${skuParts.join("-")}`
              : skuParts.length > 0
              ? skuParts.join("-")
              : product.masterSku;

          let targetSku = autoVariantSku;
          let counter = 1;
          while (usedSkus.has(targetSku.toLowerCase().trim())) {
            targetSku = `${autoVariantSku}-${counter}`;
            counter++;
          }
          usedSkus.add(targetSku.toLowerCase().trim());

          const variant = await tx.productVariant.create({
            data: {
              productId: product.id,
              userId: product.userId,
              variantSku: targetSku,
              cost: Number(product.productCost) || 0,
              mrp: Number(product.mrp) || 0,
              myntraSku: product.myntraSku,
              fsnCode: product.fsnCode,
              asin: product.asin,
              rackAddress: product.rackAddress,
              isActive: product.isActive,
            },
          });

          await tx.productVariantAttribute.createMany({
            data: [
              ...combo.map((va) => ({
                productVariantId: variant.id,
                productAttributeId: va.productAttributeId,
                userId: product.userId,
                attributeValue: va.attributeValue,
              })),
              ...nonComboAttrs.map((nca) => ({
                productVariantId: variant.id,
                productAttributeId: nca.productAttributeId,
                userId: product.userId,
                attributeValue: nca.attributeValue,
              })),
            ],
          });
        }
      } else {
      const baseVariant = await tx.productVariant.create({
        data: {
          productId: product.id,
          userId: product.userId,
          variantSku: product.masterSku,
          cost: Number(product.productCost) || 0,
          mrp: Number(product.mrp) || 0,
          myntraSku: product.myntraSku,
          fsnCode: product.fsnCode,
          asin: product.asin,
          rackAddress: product.rackAddress,
          isActive: product.isActive,
        },
      });
      const validAttrsToLink = parsedAttrs
        .filter((a) => a.productAttributeId && a.parts.length > 0)
        .map((a) => ({
          productVariantId: baseVariant.id,
          productAttributeId: a.productAttributeId,
          userId: product.userId,
          attributeValue: a.parts[0],
        }));
      if (validAttrsToLink.length > 0) {
        await tx.productVariantAttribute.createMany({
          data: validAttrsToLink,
        });
      }
    }
  }

    // Return Product With Attributes and Variants
    return await tx.product.findUnique({
      where: {
        id: product.id,
      },
      include: {
        attributes: true,
        variants: {
          include: {
            attributes: {
              include: {
                productAttribute: true,
              },
            },
          },
        },
      },
    });
  }, {
    maxWait: 15000,
    timeout: 60000,
  });
};

// ======================================================
// Get All Products
// ======================================================

export const getProductsByUserId = async (userId) => {
  return await prisma.product.findMany({
    where: {
      userId,
    },

    include: {
      attributes: true,
      variants: {
        include: {
          attributes: {
            include: {
              productAttribute: true,
            },
          },
          inventories: {
            select: {
              id: true,
              availableStock: true,
              reservedStock: true,
              reorderLevel: true,
              warehouseId: true,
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
// Get Product By Id
// ======================================================

export const getProductById = async (id, userId) => {
  return await prisma.product.findFirst({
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
              productAttribute: true,
            },
          },
          inventories: {
            include: {
              warehouse: true,
            },
          },
        },
      },
    },
  });
};

// ======================================================
// Find Product By Master SKU
// ======================================================

export const findProductByMasterSku = async (masterSku, userId) => {
  return await prisma.product.findFirst({
    where: {
      masterSku,
      userId,
    },
  });
};


// ======================================================
// Update Product
// ======================================================

export const updateProduct = async (id, data) => {
  const { attributes = [], warehouseStocks, ...productData } = data;
  void warehouseStocks;
  const updateData = { ...productData };
  if (Array.isArray(productData.colors)) {
    updateData.colors = { set: productData.colors };
  }
  if (productData.marketplace !== undefined) {
    updateData.marketplace = Array.isArray(productData.marketplace)
      ? productData.marketplace.join(", ")
      : String(productData.marketplace || "All");
  }
  if (productData.gender !== undefined) {
    updateData.gender = Array.isArray(productData.gender)
      ? productData.gender.join(", ")
      : String(productData.gender || "");
  }

  return await prisma.$transaction(
    async (tx) => {
    // ======================================================
    // Update Product
    // ======================================================

    const updatedProduct = await tx.product.update({
      where: {
        id,
      },
      data: updateData,
    });
    const currentUserId = updatedProduct.userId;

    // ======================================================
    // Existing Attributes
    // ======================================================

    const existingAttributes = await tx.productAttribute.findMany({
      where: {
        productId: id,
      },
    });

    // If any incoming attribute is missing id, match it with existing attributes by attributeName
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

    // Existing IDs
    const existingIds = existingAttributes.map((item) => item.id);

    // Incoming IDs
    const incomingIds = attributes
      .filter((item) => item.id)
      .map((item) => item.id);

    // ======================================================
    // Update Existing Attributes in Parallel
    // ======================================================

    const attributesToUpdate = attributes.filter((a) => a.id);
    if (attributesToUpdate.length > 0) {
      await Promise.all(
        attributesToUpdate.map((attribute) =>
          tx.productAttribute.updateMany({
            where: {
              id: attribute.id,
              productId: id,
            },
            data: {
              attributeName: attribute.attributeName.trim(),
            },
          })
        )
      );
    }

    // ======================================================
    // Create New Attributes
    // ======================================================

    const duplicateNames = new Set();

    for (const attribute of attributes) {
      const key = attribute.attributeName.trim().toLowerCase();

      if (duplicateNames.has(key)) {
        throw new Error(`Duplicate attribute "${attribute.attributeName}".`);
      }

      duplicateNames.add(key);
    }

    const newAttributes = attributes.filter(
      (item) => !item.id && item.attributeName && item.attributeName.trim()
    );

    if (newAttributes.length > 0) {
      await tx.productAttribute.createMany({
        data: newAttributes.map((attribute) => ({
          productId: id,
          userId: currentUserId,
          attributeName: attribute.attributeName.trim(),
        })),
        skipDuplicates: true,
      });
    }

    // ======================================================
    // Delete Removed Attributes in Batch
    // ======================================================

    const deletedIds = existingIds.filter(
      (item) => !incomingIds.includes(item),
    );

    if (deletedIds.length > 0) {
      await tx.productVariantAttribute.deleteMany({
        where: {
          productAttributeId: { in: deletedIds },
        },
      });

      await tx.productAttribute.deleteMany({
        where: {
          id: { in: deletedIds },
        },
      });
    }

    // ======================================================
    // Update or Create Variant Values
    // ======================================================

    const allProductAttributes = await tx.productAttribute.findMany({
      where: { productId: id },
    });

    const allVariants = await tx.productVariant.findMany({
      where: { productId: id },
      orderBy: { createdAt: "asc" },
      include: {
        attributes: {
          include: {
            productAttribute: true,
          },
        },
      },
    });

    const parsedAttrValues = attributes.map((attr) => {
      const matched = allProductAttributes.find(
        (pa) =>
          (attr.id && pa.id === attr.id) ||
          pa.attributeName.trim().toLowerCase() === attr.attributeName.trim().toLowerCase()
      );
      const rawVal =
        attr.attributeValue !== undefined && attr.attributeValue !== null
          ? String(attr.attributeValue).trim()
          : "";
      const parts = rawVal
        ? rawVal
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        : [];
      return {
        productAttributeId: matched ? matched.id : attr.id,
        attributeName: attr.attributeName,
        parts,
        rawVal,
      };
    });

    const activeProduct = await tx.product.findUnique({ where: { id } });
    const activeMasterSku = productData.masterSku || activeProduct?.masterSku || "";
    const oldMasterSku = activeProduct?.masterSku ? activeProduct.masterSku.trim() : "";
    const newMasterSku = activeMasterSku.trim();
    const isMasterSkuChanged = Boolean(oldMasterSku && newMasterSku && oldMasterSku !== newMasterSku);

    const targetCombinations = generateCartesianCombinations(parsedAttrValues);

    if (targetCombinations.length > 0) {
      const matchedVariantIds = new Set();
      const usedComboIndices = new Set();
      const usedSkusSet = new Set(
        allVariants.map((v) => (v.variantSku || "").toLowerCase().trim()).filter(Boolean)
      );

      // Pass 1: Match existing variants accurately by Color & Size or by variantSku
      const pass1Ops = [];
      for (let cIdx = 0; cIdx < targetCombinations.length; cIdx++) {
        const combo = targetCombinations[cIdx];
        const comboColor = combo.find((ca) =>
          ["colour", "color"].includes((ca.attributeName || "").toLowerCase().trim())
        )?.attributeValue?.toLowerCase().trim();
        const comboSize = combo.find((ca) =>
          ["size"].includes((ca.attributeName || "").toLowerCase().trim())
        )?.attributeValue?.toLowerCase().trim();

        const skuParts = combo
          .filter((va) => (va.attributeName || "").toLowerCase() !== "gender")
          .map((va) => va.attributeValue)
          .filter(Boolean);
        const autoVariantSku =
          skuParts.length > 0 && activeMasterSku
            ? `${activeMasterSku}-${skuParts.join("-")}`
            : skuParts.length > 0
            ? skuParts.join("-")
            : activeMasterSku;

        // 1. Try matching by exact variantSku
        let matched = allVariants.find(
          (v) =>
            v &&
            !matchedVariantIds.has(v.id) &&
            v.variantSku.toLowerCase().trim() === autoVariantSku.toLowerCase().trim()
        );

        // 2. Try matching by Color and Size attributes
        if (!matched) {
          matched = allVariants.find((v) => {
            if (!v || matchedVariantIds.has(v.id)) return false;
            const vAttrs = v.attributes || [];
            const vColor = vAttrs.find((va) =>
              ["colour", "color"].includes(
                (va.productAttribute?.attributeName || "").toLowerCase().trim()
              )
            )?.attributeValue?.toLowerCase().trim();
            const vSize = vAttrs.find((va) =>
              ["size"].includes(
                (va.productAttribute?.attributeName || "").toLowerCase().trim()
              )
            )?.attributeValue?.toLowerCase().trim();

            if (comboColor && comboSize) {
              return vColor === comboColor && vSize === comboSize;
            }
            if (comboSize) {
              return vSize === comboSize;
            }
            if (comboColor) {
              return vColor === comboColor;
            }
            return false;
          });
        }

        // 3. Fallback: match by SKU substring
        if (!matched) {
          matched = allVariants.find((v) => {
            if (!v || matchedVariantIds.has(v.id)) return false;
            const skuLower = (v.variantSku || "").toLowerCase();
            if (comboColor && comboSize) {
              return skuLower.includes(comboColor) && skuLower.includes(comboSize);
            }
            if (comboSize) {
              return skuLower.endsWith(`-${comboSize}`) || skuLower === comboSize;
            }
            return false;
          });
        }

        if (matched) {
          matchedVariantIds.add(matched.id);
          usedComboIndices.add(cIdx);

          pass1Ops.push(async () => {
            // Update variantSku when masterSku or attribute values/count changed (excluding gender/marketplace)
            if (isMasterSkuChanged || matched.variantSku.trim() !== autoVariantSku.trim()) {
              let updatedSku = autoVariantSku;

              // Check if another variant already holds this updatedSku
              const isTaken = allVariants.some(
                (v) => v.id !== matched.id && v.variantSku.toLowerCase().trim() === updatedSku.toLowerCase().trim()
              );

              if (!isTaken && updatedSku !== matched.variantSku) {
                await tx.productVariant.update({
                  where: { id: matched.id },
                  data: { variantSku: updatedSku },
                });
                usedSkusSet.delete(matched.variantSku.toLowerCase().trim());
                usedSkusSet.add(updatedSku.toLowerCase().trim());
              }
            }

            const existingAttrs = matched.attributes || [];
            const attrOps = [];
            for (const ca of combo) {
              const existingPva = existingAttrs.find((a) => {
                if (ca.productAttributeId && a.productAttributeId === ca.productAttributeId) return true;
                const eaName = (a.productAttribute?.attributeName || "").toLowerCase().trim();
                const caName = (ca.attributeName || "").toLowerCase().trim();
                return eaName && caName && eaName === caName;
              });

              if (existingPva) {
                if (existingPva.attributeValue?.trim() !== ca.attributeValue?.trim()) {
                  attrOps.push(
                    tx.productVariantAttribute.update({
                      where: { id: existingPva.id },
                      data: { attributeValue: ca.attributeValue },
                    })
                  );
                }
              } else if (ca.productAttributeId) {
                attrOps.push(
                  tx.productVariantAttribute.create({
                    data: {
                      productVariantId: matched.id,
                      productAttributeId: ca.productAttributeId,
                      userId: currentUserId,
                      attributeValue: ca.attributeValue,
                    },
                  })
                );
              }
            }

            const deleteAttrIds = existingAttrs
              .filter(
                (ea) =>
                  !["gender", "marketplace"].includes(
                    (ea.productAttribute?.attributeName || "").toLowerCase().trim()
                  ) && !combo.some((ca) => ca.productAttributeId === ea.productAttributeId)
              )
              .map((ea) => ea.id);

            if (deleteAttrIds.length > 0) {
              attrOps.push(
                tx.productVariantAttribute.deleteMany({
                  where: { id: { in: deleteAttrIds } },
                })
              );
            }

            if (attrOps.length > 0) {
              await Promise.all(attrOps);
            }
          });
        }
      }

      if (pass1Ops.length > 0) {
        await Promise.all(pass1Ops.map((op) => op()));
      }

      // Pass 2: Reuse unmatched existing variants for remaining combos in parallel
      const remainingComboIndices = targetCombinations
        .map((_, idx) => idx)
        .filter((idx) => !usedComboIndices.has(idx));

      const unmatchedVariants = allVariants.filter((v) => !matchedVariantIds.has(v.id));

      const pass2Ops = [];
      for (let i = 0; i < Math.min(remainingComboIndices.length, unmatchedVariants.length); i++) {
        const cIdx = remainingComboIndices[i];
        const combo = targetCombinations[cIdx];
        const variant = unmatchedVariants[i];

        matchedVariantIds.add(variant.id);
        usedComboIndices.add(cIdx);

        const skuParts = combo
          .filter((va) => (va.attributeName || "").toLowerCase() !== "gender")
          .map((va) => va.attributeValue)
          .filter(Boolean);
        const autoVariantSku =
          skuParts.length > 0 && activeMasterSku
            ? `${activeMasterSku}-${skuParts.join("-")}`
            : skuParts.length > 0
            ? skuParts.join("-")
            : activeMasterSku;

        // Determine safe, collision-free targetSku
        let targetSku = autoVariantSku;
        const isSkuTaken = allVariants.some(
          (v) => v.id !== variant.id && v.variantSku.toLowerCase().trim() === targetSku.toLowerCase().trim()
        );

        if (isSkuTaken) {
          let counter = 1;
          let candidate = `${targetSku}-${counter}`;
          while (
            allVariants.some(
              (v) => v.id !== variant.id && v.variantSku.toLowerCase().trim() === candidate.toLowerCase().trim()
            )
          ) {
            counter++;
            candidate = `${targetSku}-${counter}`;
          }
          targetSku = candidate;
        }

        pass2Ops.push(async () => {
          if (variant.variantSku !== targetSku) {
            await tx.productVariant.update({
              where: { id: variant.id },
              data: { variantSku: targetSku },
            });
            usedSkusSet.delete(variant.variantSku.toLowerCase().trim());
            usedSkusSet.add(targetSku.toLowerCase().trim());
          }

          const existingAttrs = variant.attributes || [];
          const attrOps = [];
          for (const ca of combo) {
            const existingPva = existingAttrs.find((a) => {
              if (ca.productAttributeId && a.productAttributeId === ca.productAttributeId) return true;
              const eaName = (a.productAttribute?.attributeName || "").toLowerCase().trim();
              const caName = (ca.attributeName || "").toLowerCase().trim();
              return eaName && caName && eaName === caName;
            });

            if (existingPva) {
              if (existingPva.attributeValue?.trim() !== ca.attributeValue?.trim()) {
                attrOps.push(
                  tx.productVariantAttribute.update({
                    where: { id: existingPva.id },
                    data: { attributeValue: ca.attributeValue },
                  })
                );
              }
            } else if (ca.productAttributeId) {
              attrOps.push(
                tx.productVariantAttribute.create({
                  data: {
                    productVariantId: variant.id,
                    productAttributeId: ca.productAttributeId,
                    userId: currentUserId,
                    attributeValue: ca.attributeValue,
                  },
                })
              );
            }
          }

          const deleteAttrIds = existingAttrs
            .filter((ea) => !combo.some((ca) => ca.productAttributeId === ea.productAttributeId))
            .map((ea) => ea.id);

          if (deleteAttrIds.length > 0) {
            attrOps.push(
              tx.productVariantAttribute.deleteMany({
                where: { id: { in: deleteAttrIds } },
              })
            );
          }

          if (attrOps.length > 0) {
            await Promise.all(attrOps);
          }
        });
      }

      if (pass2Ops.length > 0) {
        await Promise.all(pass2Ops.map((op) => op()));
      }

      // Pass 3: Create missing combination variants sequentially to avoid SKU collision race condition
      const stillUnusedComboIndices = targetCombinations
        .map((_, idx) => idx)
        .filter((idx) => !usedComboIndices.has(idx));

      const nonComboAttrs = parsedAttrValues
        .filter(
          (a) =>
            a.productAttributeId &&
            Array.isArray(a.parts) &&
            a.parts.length > 0 &&
            ["gender", "marketplace"].includes((a.attributeName || "").toLowerCase().trim())
        )
        .map((a) => ({
          productAttributeId: a.productAttributeId,
          attributeValue: a.parts.join(", "),
        }));

      for (const cIdx of stillUnusedComboIndices) {
        const combo = targetCombinations[cIdx];
        const skuParts = combo
          .filter((va) => (va.attributeName || "").toLowerCase() !== "gender")
          .map((va) => va.attributeValue)
          .filter(Boolean);
        const autoVariantSku =
          skuParts.length > 0 && activeMasterSku
            ? `${activeMasterSku}-${skuParts.join("-")}`
            : skuParts.length > 0
            ? skuParts.join("-")
            : activeMasterSku;

        let targetSku = autoVariantSku;
        let counter = 1;
        while (usedSkusSet.has(targetSku.toLowerCase().trim())) {
          targetSku = `${autoVariantSku}-${counter}`;
          counter++;
        }
        usedSkusSet.add(targetSku.toLowerCase().trim());

        const newVar = await tx.productVariant.create({
          data: {
            productId: id,
            userId: currentUserId,
            variantSku: targetSku,
            cost: Number(activeProduct?.productCost) || 0,
            mrp: Number(activeProduct?.mrp) || 0,
            myntraSku: activeProduct?.myntraSku,
            fsnCode: activeProduct?.fsnCode,
            asin: activeProduct?.asin,
            rackAddress: activeProduct?.rackAddress,
            isActive: activeProduct?.isActive ?? true,
          },
        });

        await tx.productVariantAttribute.createMany({
          data: [
            ...combo
              .filter((ca) => Boolean(ca.productAttributeId))
              .map((ca) => ({
                productVariantId: newVar.id,
                productAttributeId: ca.productAttributeId,
                userId: currentUserId,
                attributeValue: ca.attributeValue,
              })),
            ...nonComboAttrs.map((nca) => ({
              productVariantId: newVar.id,
              productAttributeId: nca.productAttributeId,
              userId: currentUserId,
              attributeValue: nca.attributeValue,
            })),
          ],
        });
      }

      // Pass 4: Clean up variants of removed sizes/colors, while preserving custom added variants
      const validSizes = (
        parsedAttrValues.find((a) =>
          ["size"].includes((a.attributeName || "").toLowerCase().trim())
        )?.parts || []
      ).map((s) => s.toLowerCase().trim());

      const validColors = (
        parsedAttrValues.find((a) =>
          ["colour", "color"].includes((a.attributeName || "").toLowerCase().trim())
        )?.parts || []
      ).map((c) => c.toLowerCase().trim());

      const oldProductColors = Array.isArray(activeProduct?.colors)
        ? activeProduct.colors.map((c) => c.toLowerCase().trim())
        : [];

      const oldProductSizes = (activeProduct?.sizeList || "")
        .split(",")
        .map((s) => s.toLowerCase().trim())
        .filter(Boolean);

      const removedVariantIds = [];

      for (const variant of allVariants) {
        if (!matchedVariantIds.has(variant.id)) {
          const vAttrs = variant.attributes || [];
          let vSize = "";
          let vColor = "";

          for (const a of vAttrs) {
            const paName = (
              a.productAttribute?.attributeName ||
              allProductAttributes.find((pa) => pa.id === a.productAttributeId)?.attributeName ||
              ""
            ).toLowerCase().trim();
            const val = (a.attributeValue || "").toLowerCase().trim();
            if (["size"].includes(paName) && val) {
              vSize = val;
            } else if (["colour", "color"].includes(paName) && val) {
              vColor = val;
            }
          }

          if (!vSize || !vColor) {
            const rawSku = (variant.variantSku || "").trim();
            const masterPrefix = activeMasterSku.trim();
            if (rawSku && masterPrefix && rawSku.startsWith(masterPrefix + "-")) {
              const remainder = rawSku.slice(masterPrefix.length + 1);
              const parts = remainder.split("-");
              if (parts.length >= 2) {
                if (!vColor) vColor = parts[0].toLowerCase().trim();
                if (!vSize) vSize = parts[parts.length - 1].toLowerCase().trim();
              } else if (parts.length === 1) {
                if (!vSize) vSize = parts[0].toLowerCase().trim();
              }
            } else {
              const parts = rawSku.split("-");
              if (parts.length >= 2) {
                if (!vSize) vSize = parts[parts.length - 1].toLowerCase().trim();
                if (!vColor) vColor = parts[parts.length - 2].toLowerCase().trim();
              }
            }
          }

          // A size is removed if it was part of the product's defined sizes, but is no longer in validSizes
          const isSizeRemoved = Boolean(
            vSize &&
            oldProductSizes.length > 0 &&
            oldProductSizes.includes(vSize) &&
            !validSizes.includes(vSize)
          );

          // A color is removed if it was part of the product's defined colors, but is no longer in validColors
          const isColorRemoved = Boolean(
            vColor &&
            oldProductColors.length > 0 &&
            oldProductColors.includes(vColor) &&
            !validColors.includes(vColor)
          );

          // An attribute was deleted and this unmatched variant is an obsolete combination
          const hadDeletedAttribute = deletedIds.length > 0;

          if (isSizeRemoved || isColorRemoved || hadDeletedAttribute) {
            removedVariantIds.push(variant.id);
          } else if (isMasterSkuChanged) {
            // Unmatched custom variant whose size/color was NOT removed: update masterSku prefix if needed
            if (variant.variantSku.startsWith(oldMasterSku)) {
              const updatedSku = `${newMasterSku}${variant.variantSku.slice(oldMasterSku.length)}`;
              const isTaken = allVariants.some(
                (v) => v.id !== variant.id && v.variantSku.toLowerCase().trim() === updatedSku.toLowerCase().trim()
              );
              if (!isTaken && updatedSku !== variant.variantSku) {
                await tx.productVariant.update({
                  where: { id: variant.id },
                  data: { variantSku: updatedSku },
                });
                usedSkusSet.delete(variant.variantSku.toLowerCase().trim());
                usedSkusSet.add(updatedSku.toLowerCase().trim());
              }
            }
          }
        }
      }

      if (removedVariantIds.length > 0) {
        try {
          await tx.orderItem.updateMany({
            where: { productVariantId: { in: removedVariantIds } },
            data: { productVariantId: null },
          });
        } catch (e) {
          // ignore if orderItem relation allows or not
        }
        await tx.productVariant.deleteMany({
          where: { id: { in: removedVariantIds } },
        });
      }
    }

    // ======================================================
    // Return Updated Product
    // ======================================================

    return await tx.product.findUnique({
      where: {
        id,
      },
      include: {
        attributes: true,
        variants: {
          include: {
            attributes: {
              include: {
                productAttribute: true,
              },
            },
          },
        },
      },
    });
  },
  {
    maxWait: 10000,
    timeout: 60000,
  });
};

// ======================================================
// Delete Product
// ======================================================

export const deleteProduct = async (id, userId) => {
  return await prisma.product.deleteMany({
    where: {
      id,
      userId,
    },
  });
};

// ======================================================
// Update Product Status
// ======================================================

export const updateProductStatus = async (id, isActive) => {
  return await prisma.product.update({
    where: {
      id,
    },
    data: {
      isActive,
    },
  });
};

// ======================================================
// Get Product Stats
// ======================================================

export const getProductStats = async (userId) => {
  const totalProducts = await prisma.product.count({
    where: {
      userId,
    },
  });

  const activeProducts = await prisma.product.count({
    where: {
      userId,
      isActive: true,
    },
  });

  const inactiveProducts = await prisma.product.count({
    where: {
      userId,
      isActive: false,
    },
  });

  return {
    totalProducts,
    activeProducts,
    inactiveProducts,
  };
};

// ======================================================
// Find Product By ASIN
// ======================================================

export const findProductByAsin = async (asin, userId) => {
  if (!asin) return null;
  return await prisma.product.findFirst({
    where: {
      asin,
      userId,
    },
  });
};

// ======================================================
// Find Product By Name
// ======================================================

export const findProductByName = async (productName, userId) => {
  return await prisma.product.findFirst({
    where: {
      productName,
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
