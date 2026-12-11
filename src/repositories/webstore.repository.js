import prisma from "../config/prisma.js";
import {
  getMarketplaceMediaSubfolder,
  resolveCompanyMediaFileUrl,
  toCompanyMediaNasPath,
} from "../utils/companyMediaNasPath.js";

export const getNextWebstoreCodeRepo = async (userId) => {
  const latest = await prisma.webstore.findFirst({
    where: { userId },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  return latest && typeof latest.code === "number" ? latest.code + 1 : 1;
};

export const findWebstoreByNameRepo = async (storeName, userId) => {
  return await prisma.webstore.findFirst({
    where: {
      userId,
      storeName: {
        equals: storeName.trim(),
        mode: "insensitive",
      },
    },
  });
};

const hydrateWebstoresWithDefaultLogos = async (stores) => {
  const list = Array.isArray(stores) ? stores : stores ? [stores] : [];
  if (list.length === 0) return stores;

  const needDefault = list.some((s) => !s.marketplaceLogo || !s.marketplaceAvtar);
  if (!needDefault) return stores;

  const infoRows = await getMarketPlaceAllInfoListRepo();
  const byName = new Map(
    infoRows.map((info) => [info.marketplacename.toLowerCase(), info])
  );

  for (const store of list) {
    const info = byName.get((store.marketplaceName || "").trim().toLowerCase());
    if (!store.marketplaceLogo && info?.logoUrl) {
      store.marketplaceLogo = info.logoUrl;
    } else if (store.marketplaceLogo) {
      store.marketplaceLogo = resolveCompanyMediaFileUrl(store.marketplaceLogo);
    }
    if (!store.marketplaceAvtar && info?.avtarUrl) {
      store.marketplaceAvtar = info.avtarUrl;
    } else if (store.marketplaceAvtar) {
      store.marketplaceAvtar = resolveCompanyMediaFileUrl(store.marketplaceAvtar);
    }
  }
  return stores;
};

export const findWebstoreByIdRepo = async (id, userId) => {
  let store;
  try {
    store = await prisma.webstore.findFirst({
      where: { id, userId },
      include: {
        parentWebstore: {
          select: {
            id: true,
            storeName: true,
            marketplaceName: true,
            parentOrChild: true,
          },
        },
      },
    });
  } catch (err) {
    if (err?.code === "P2022" || String(err?.message || "").includes("parentWebstoreId")) {
      store = await prisma.webstore.findFirst({ where: { id, userId } });
    } else {
      throw err;
    }
  }
  return await hydrateWebstoresWithDefaultLogos(store);
};

export const findWebstoresRepo = async (userId, options = {}) => {
  const {
    page = 1,
    limit = 50,
    search = "",
    marketplaceName = "",
    isActive,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = options;

  const parseDate = (val) => {
    if (!val) return null;
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  };

  const isActiveFilter =
    isActive === "true" || isActive === true
      ? true
      : isActive === "false" || isActive === false
      ? false
      : undefined;

  const where = {
    userId,
    ...(marketplaceName && marketplaceName !== "All"
      ? { marketplaceName: { equals: marketplaceName, mode: "insensitive" } }
      : {}),
    ...(isActiveFilter !== undefined ? { isActive: isActiveFilter } : {}),
    ...(search
      ? {
          OR: [
            { storeName: { contains: search.trim(), mode: "insensitive" } },
            { marketplaceName: { contains: search.trim(), mode: "insensitive" } },
            { billTo: { contains: search.trim(), mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (Math.max(1, Number(page)) - 1) * Math.max(1, Number(limit));
  const take = Math.max(1, Number(limit));

  const validSortFields = [
    "storeName",
    "marketplaceName",
    "billTo",
    "skuCount",
    "registrationDate",
    "isActive",
    "createdAt",
  ];
  const orderField = validSortFields.includes(sortBy) ? sortBy : "createdAt";
  const orderDirection = sortOrder?.toLowerCase() === "asc" ? "asc" : "desc";

  const [webstores, total] = await Promise.all([
    prisma.webstore
      .findMany({
        where,
        orderBy: { [orderField]: orderDirection },
        skip,
        take,
        include: {
          parentWebstore: {
            select: {
              id: true,
              storeName: true,
              marketplaceName: true,
              parentOrChild: true,
            },
          },
        },
      })
      .catch((err) => {
        if (err?.code === "P2022" || String(err?.message || "").includes("parentWebstoreId")) {
          return prisma.webstore.findMany({
            where,
            orderBy: { [orderField]: orderDirection },
            skip,
            take,
          });
        }
        throw err;
      }),
    prisma.webstore.count({ where }),
  ]);

  const hydrated = await hydrateWebstoresWithDefaultLogos(webstores);

  return {
    webstores: hydrated,
    total,
    page: Number(page),
    limit: Number(limit),
    totalPages: Math.ceil(total / take) || 1,
  };
};

export const createWebstoreRepo = async (userId, data) => {
  let code = data.code;
  if (!code || code === 0) {
    code = await getNextWebstoreCodeRepo(userId);
  }

  const parseDate = (val) => {
    if (!val) return null;
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  };

  return await prisma.webstore.create({
    data: {
      ...data,
      code,
      userId,
      registrationDate: parseDate(data.registrationDate) || new Date(),
      lastPaymentDate: parseDate(data.lastPaymentDate),
    },
  });
};

export const updateWebstoreRepo = async (id, userId, data) => {
  const parseDate = (val) => {
    if (!val) return null;
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  };

  const payload = { ...data };
  if ("registrationDate" in payload) {
    payload.registrationDate = parseDate(payload.registrationDate) || new Date();
  }
  if ("lastPaymentDate" in payload) {
    payload.lastPaymentDate = parseDate(payload.lastPaymentDate);
  }

  return await prisma.webstore.update({
    where: { id, userId },
    data: payload,
  });
};

export const toggleWebstoreStatusRepo = async (id, userId) => {
  const existing = await findWebstoreByIdRepo(id, userId);
  if (!existing) {
    throw new Error("Webstore not found.");
  }

  return await prisma.webstore.update({
    where: { id, userId },
    data: {
      isActive: !existing.isActive,
    },
  });
};

export const deleteWebstoreRepo = async (id, userId) => {
  return await prisma.webstore.delete({
    where: { id, userId },
  });
};

export const findParentWebstoresRepo = async (userId, marketplaceName) => {
  return await prisma.webstore.findMany({
    where: {
      userId,
      parentOrChild: "Parent",
      ...(marketplaceName ? { marketplaceName } : {}),
    },
    select: {
      id: true,
      storeName: true,
      marketplaceName: true,
      code: true,
    },
    orderBy: { storeName: "asc" },
  });
};

export const checkChildWebstoresExistRepo = async (parentId, userId) => {
  const count = await prisma.webstore.count({
    where: {
      userId,
      parentWebstoreId: parentId,
    },
  });
  return count > 0;
};

export const MARKETPLACE_ALL_INFO_SEQUENCE = [
  "AJIO",
  "AJIO-DROPSHIP",
  "Amazon",
  "Amazon-FBA",
  "ANTOKIN",
  "Arihant Enterprise",
  "ASORT",
  "Bewakoof.com",
  "Bijnis",
  "BulBul",
  "CityMall",
  "CloudTail",
  "Club Factory",
  "Craftsvilla",
  "Cubber",
  "Dhani",
  "EBay",
  "EthnicRoop",
  "Facebook",
  "Fashion And You",
  "Fasoon",
  "FirstCry",
  "Flipkart",
  "Flipkart Advantage",
  "Foop",
  "Generic",
  "GlowRoad",
  "GOFYND",
  "Gurik",
  "HomeShop18",
  "Indian Weddings",
  "Indiarush",
  "IndZola",
  "Jabong",
  "JIO-MART",
  "Kraftly",
  "Lalan Art",
  "Laxmipati",
  "Limeroad",
  "Limeroad-SOR",
  "LovzMe",
  "Mall91",
  "Meesho",
  "Meesho WS",
  "Mirraw",
  "Monika Silk Mill",
  "Myntra",
  "Myntra Jabong",
  "Naaptol",
  "Nine Colours",
  "NuShop",
  "NYKAA",
  "OH-YA",
  "OrderCook",
  "Paytm",
  "Paytm FC",
  "PeachMode",
  "Pitarawala",
  "Rediff",
  "Rheycart",
  "Saree Flame",
  "SareeO",
  "SellTM",
  "ShareKart",
  "Shop 101",
  "Shop CJ",
  "Shopclues",
  "Shopdeck",
  "Shopee",
  "Shopify",
  "Simsim",
  "SmartBiz",
  "Smytten",
  "Snapdeal",
  "Snapdeal Plus",
  "Snapmint",
  "Solv",
  "Spoyl",
  "Style Amaze",
  "TATA CLIQ",
  "Tiexa",
  "Trell",
  "Trendy Bharat",
  "TunTun",
  "Udaan",
  "VastraQueen",
  "Voehoo",
  "Voonik",
  "WeMore",
  "WhatsApp",
  "WholesaleBox",
  "Wishbook",
  "WMall",
  "Wooplr",
  "Yaari",
  "YoYo",
  "Zinnga",
  "Zipker",
];

let marketplaceSeededPromise = null;

const runEnsureMarketPlaceAllInfoSeeded = async () => {
  const existing = await prisma.marketPlaceAllInfo.findMany({
    select: {
      marketplacename: true,
      displayOrder: true,
      logo: true,
      avtar: true,
    },
  });
  const existingMap = new Map(
    existing.map((item) => [item.marketplacename, item])
  );

  const missing = [];
  const updateNames = [];
  const updateOrders = [];
  const updateLogos = [];
  const updateAvtars = [];

  MARKETPLACE_ALL_INFO_SEQUENCE.forEach((name, idx) => {
    const defaultLogoNas = `/mnt/qnap-vms/company-media/${getMarketplaceMediaSubfolder(name, "logo")}`;
    const defaultAvtarNas = `/mnt/qnap-vms/company-media/${getMarketplaceMediaSubfolder(name, "avtar")}`;
    const ex = existingMap.get(name);

    if (!ex) {
      missing.push({
        marketplacename: name,
        displayOrder: idx,
        logo: defaultLogoNas,
        avtar: defaultAvtarNas,
      });
    } else {
      const resolvedLogoNas = toCompanyMediaNasPath(ex.logo || defaultLogoNas) || defaultLogoNas;
      const resolvedAvtarNas = toCompanyMediaNasPath(ex.avtar || defaultAvtarNas) || defaultAvtarNas;

      const needsOrder = ex.displayOrder !== idx;
      const needsLogo = !ex.logo || ex.logo.startsWith("/uploads/");
      const needsAvtar = !ex.avtar || ex.avtar.startsWith("/uploads/");

      if (needsOrder || needsLogo || needsAvtar) {
        updateNames.push(name);
        updateOrders.push(idx);
        updateLogos.push(needsLogo ? resolvedLogoNas : ex.logo);
        updateAvtars.push(needsAvtar ? resolvedAvtarNas : ex.avtar);
      }
    }
  });

  if (missing.length > 0) {
    await prisma.marketPlaceAllInfo.createMany({
      data: missing,
      skipDuplicates: true,
    });
  }

  if (updateNames.length > 0) {
    await prisma.$executeRaw`
      UPDATE "MarketPlaceAllInfo" AS m
      SET
        "displayOrder" = v.display_order,
        "logo" = v.logo,
        "avtar" = v.avtar,
        "updatedAt" = NOW()
      FROM unnest(
        ${updateNames}::text[],
        ${updateOrders}::integer[],
        ${updateLogos}::text[],
        ${updateAvtars}::text[]
      ) AS v(name, display_order, logo, avtar)
      WHERE m."marketplacename" = v.name
    `;
  }

  // Safely backfill logoUrl/avtarUrl columns if present in DB without failing if unmigrated
  try {
    await prisma.$executeRaw`
      UPDATE "MarketPlaceAllInfo"
      SET
        "logoUrl" = CASE
          WHEN "logoUrl" IS NULL OR "logoUrl" LIKE '/uploads/%' THEN "logo"
          ELSE "logoUrl"
        END,
        "avtarUrl" = CASE
          WHEN "avtarUrl" IS NULL OR "avtarUrl" LIKE '/uploads/%' THEN "avtar"
          ELSE "avtarUrl"
        END
      WHERE "logoUrl" IS NULL
         OR "logoUrl" LIKE '/uploads/%'
         OR "avtarUrl" IS NULL
         OR "avtarUrl" LIKE '/uploads/%'
    `;
  } catch {
    // Ignore if logoUrl/avtarUrl columns are not yet present in DB
  }
};

export const ensureMarketPlaceAllInfoSeededRepo = async () => {
  if (!marketplaceSeededPromise) {
    marketplaceSeededPromise = runEnsureMarketPlaceAllInfoSeeded().catch((err) => {
      marketplaceSeededPromise = null;
      throw err;
    });
  }
  return await marketplaceSeededPromise;
};

const hydrateMarketplaceUrls = async (rows) => {
  const list = Array.isArray(rows) ? rows : rows ? [rows] : [];
  if (list.length === 0) return rows;

  for (const item of list) {
    const defaultLogoNas = `/mnt/qnap-vms/company-media/${getMarketplaceMediaSubfolder(item.marketplacename, "logo")}`;
    const defaultAvtarNas = `/mnt/qnap-vms/company-media/${getMarketplaceMediaSubfolder(item.marketplacename, "avtar")}`;
    const rawLogo = item.logoUrl || item.logo || defaultLogoNas;
    const rawAvtar = item.avtarUrl || item.avtar || defaultAvtarNas;
    item.logoUrl = resolveCompanyMediaFileUrl(rawLogo);
    item.avtarUrl = resolveCompanyMediaFileUrl(rawAvtar);
  }
  return rows;
};

export const getMarketPlaceAllInfoListRepo = async () => {
  await ensureMarketPlaceAllInfoSeededRepo();
  const rows = await prisma.marketPlaceAllInfo.findMany({
    where: {
      marketplacename: { in: MARKETPLACE_ALL_INFO_SEQUENCE },
    },
    orderBy: { displayOrder: "asc" },
  });
  return await hydrateMarketplaceUrls(rows);
};

export const getMarketPlaceAllInfoByNameRepo = async (marketplacename) => {
  if (!marketplacename) return null;
  await ensureMarketPlaceAllInfoSeededRepo();
  const row = await prisma.marketPlaceAllInfo.findFirst({
    where: {
      marketplacename: {
        equals: marketplacename.trim(),
        mode: "insensitive",
      },
    },
  });
  return await hydrateMarketplaceUrls(row);
};

export const upsertMarketPlaceAllInfoRepo = async (data) => {
  const name = data.marketplacename?.trim();
  if (!name) {
    throw new Error("Marketplace name is required.");
  }
  const idx = MARKETPLACE_ALL_INFO_SEQUENCE.indexOf(name);
  const displayOrder = idx >= 0 ? idx : 999;

  const saved = await prisma.marketPlaceAllInfo.upsert({
    where: { marketplacename: name },
    create: {
      marketplacename: name,
      displayOrder,
      logo: data.logo || null,
      avtar: data.avtar || null,
      billTo: data.billTo || null,
      address1: data.address1 || null,
      address2: data.address2 || null,
      city: data.city || null,
      pincode: data.pincode || null,
      state: data.state || null,
      gst: data.gst || null,
    },
    update: {
      ...(data.logo !== undefined ? { logo: data.logo || null } : {}),
      ...(data.avtar !== undefined ? { avtar: data.avtar || null } : {}),
      ...(data.billTo !== undefined ? { billTo: data.billTo || null } : {}),
      ...(data.address1 !== undefined ? { address1: data.address1 || null } : {}),
      ...(data.address2 !== undefined ? { address2: data.address2 || null } : {}),
      ...(data.city !== undefined ? { city: data.city || null } : {}),
      ...(data.pincode !== undefined ? { pincode: data.pincode || null } : {}),
      ...(data.state !== undefined ? { state: data.state || null } : {}),
      ...(data.gst !== undefined ? { gst: data.gst || null } : {}),
    },
  });

  if (data.logoUrl !== undefined || data.avtarUrl !== undefined) {
    await prisma.$executeRawUnsafe(
      `UPDATE "MarketPlaceAllInfo"
       SET "logoUrl" = COALESCE($1, "logoUrl"),
           "avtarUrl" = COALESCE($2, "avtarUrl")
       WHERE "id" = $3`,
      data.logoUrl ?? null,
      data.avtarUrl ?? null,
      saved.id
    );
  }

  return await hydrateMarketplaceUrls(saved);
};

export const syncEmptyMarketPlaceAllInfoRepo = async (data) => {
  const name = data?.marketplaceName?.trim();
  if (!name) return;

  const existing = await prisma.marketPlaceAllInfo.findFirst({
    where: {
      marketplacename: { equals: name, mode: "insensitive" },
    },
  });

  const idx = MARKETPLACE_ALL_INFO_SEQUENCE.indexOf(name);
  const displayOrder = idx >= 0 ? idx : 999;

  if (!existing) {
    await prisma.marketPlaceAllInfo.create({
      data: {
        marketplacename: name,
        displayOrder,
        billTo: data.billTo || null,
        address1: data.address1 || null,
        address2: data.address2 || null,
        city: data.city || null,
        pincode: data.pincode || null,
        state: data.state || null,
        gst: data.gstNo || null,
      },
    });
    return;
  }

  const patch = {};
  if (!existing.billTo && data.billTo) patch.billTo = data.billTo;
  if (!existing.address1 && data.address1) patch.address1 = data.address1;
  if (!existing.address2 && data.address2) patch.address2 = data.address2;
  if (!existing.city && data.city) patch.city = data.city;
  if (!existing.pincode && data.pincode) patch.pincode = data.pincode;
  if (!existing.state && data.state) patch.state = data.state;
  if (!existing.gst && data.gstNo) patch.gst = data.gstNo;

  if (Object.keys(patch).length > 0) {
    await prisma.marketPlaceAllInfo.update({
      where: { id: existing.id },
      data: patch,
    });
  }
};
