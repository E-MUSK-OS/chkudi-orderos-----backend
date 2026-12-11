import {
  findWebstoresRepo,
  findWebstoreByIdRepo,
  findWebstoreByNameRepo,
  getNextWebstoreCodeRepo,
  createWebstoreRepo,
  updateWebstoreRepo,
  toggleWebstoreStatusRepo,
  deleteWebstoreRepo,
  getMarketPlaceAllInfoListRepo,
  getMarketPlaceAllInfoByNameRepo,
  upsertMarketPlaceAllInfoRepo,
  syncEmptyMarketPlaceAllInfoRepo,
  findParentWebstoresRepo,
  checkChildWebstoresExistRepo,
} from "../repositories/webstore.repository.js";

import {
  getMarketplaceMediaSubfolder,
  normalizeCompanyMediaUrl,
  saveBase64Media,
  toCompanyMediaNasPath,
} from "../utils/companyMediaNasPath.js";

const resolveMarketplaceLogoToNasUrl = async (logo, marketplacename, type = "logo") => {
  if (!logo || typeof logo !== "string") return logo;
  const trimmed = logo.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:")) {
    const saved = await saveBase64Media(
      trimmed,
      getMarketplaceMediaSubfolder(marketplacename, type),
      type === "avtar" ? "avtar" : "logo"
    );
    return toCompanyMediaNasPath(saved);
  }
  return toCompanyMediaNasPath(trimmed);
};

export const getMarketPlaceAllInfoListService = async () => {
  return await getMarketPlaceAllInfoListRepo();
};

export const getMarketPlaceAllInfoByNameService = async (marketplacename) => {
  return await getMarketPlaceAllInfoByNameRepo(marketplacename);
};

export const upsertMarketPlaceAllInfoService = async (data) => {
  const payload = { ...data };
  if (payload.logo !== undefined || payload.logoUrl !== undefined) {
    const resolvedUrl = await resolveMarketplaceLogoToNasUrl(
      payload.logoUrl ?? payload.logo,
      payload.marketplacename,
      "logo"
    );
    payload.logoUrl = resolvedUrl || null;
    payload.logo = resolvedUrl ? toCompanyMediaNasPath(resolvedUrl) : null;
  }
  if (payload.avtar !== undefined || payload.avtarUrl !== undefined) {
    const resolvedUrl = await resolveMarketplaceLogoToNasUrl(
      payload.avtarUrl ?? payload.avtar,
      payload.marketplacename,
      "avtar"
    );
    payload.avtarUrl = resolvedUrl || null;
    payload.avtar = resolvedUrl ? toCompanyMediaNasPath(resolvedUrl) : null;
  }
  return await upsertMarketPlaceAllInfoRepo(payload);
};

export const getWebstoresService = async (userId, query = {}) => {
  return await findWebstoresRepo(userId, query);
};

export const getNextWebstoreCodeService = async (userId) => {
  const nextCode = await getNextWebstoreCodeRepo(userId);
  return { nextCode };
};

export const getWebstoreByIdService = async (id, userId) => {
  const store = await findWebstoreByIdRepo(id, userId);
  if (!store) {
    throw new Error("Webstore not found.");
  }
  return store;
};

export const createWebstoreService = async (userId, data) => {
  const existing = await findWebstoreByNameRepo(data.storeName, userId);
  if (existing) {
    const error = new Error(`Webstore with name "${data.storeName}" already exists.`);
    error.statusCode = 409;
    throw error;
  }

  // Validate parent-child relationship
  if (data.parentOrChild === "Child") {
    // Child must have a parent webstore ID
    if (!data.parentWebstoreId || !data.parentWebstoreId.trim()) {
      const error = new Error("Child webstore must be associated with a Parent webstore. Please select a parent.");
      error.statusCode = 400;
      throw error;
    }

    // Verify parent exists and is actually a Parent
    const parentStore = await findWebstoreByIdRepo(data.parentWebstoreId, userId);
    if (!parentStore) {
      const error = new Error("Selected parent webstore does not exist.");
      error.statusCode = 400;
      throw error;
    }

    if (parentStore.parentOrChild !== "Parent") {
      const error = new Error("A Child webstore cannot be selected as a parent. Please select a Parent webstore.");
      error.statusCode = 400;
      throw error;
    }

    // Verify same marketplace
    if (parentStore.marketplaceName !== data.marketplaceName) {
      const error = new Error(`Child webstore must belong to the same marketplace as its parent (${parentStore.marketplaceName}).`);
      error.statusCode = 400;
      throw error;
    }
  } else if (data.parentOrChild === "Parent") {
    // Parent cannot have a parent
    if (data.parentWebstoreId) {
      const error = new Error("A Parent webstore cannot be associated with another Parent.");
      error.statusCode = 400;
      throw error;
    }
  }

  const payload = { ...data };
  if (payload.marketplaceLogo !== undefined) {
    payload.marketplaceLogo = await resolveMarketplaceLogoToNasUrl(
      payload.marketplaceLogo,
      payload.marketplaceName,
      "logo"
    );
  }
  if (payload.marketplaceAvtar !== undefined) {
    payload.marketplaceAvtar = await resolveMarketplaceLogoToNasUrl(
      payload.marketplaceAvtar,
      payload.marketplaceName,
      "avtar"
    );
  }

  const created = await createWebstoreRepo(userId, payload);
  await syncEmptyMarketPlaceAllInfoRepo(payload).catch(() => {});
  return created;
};

export const updateWebstoreService = async (id, userId, data) => {
  const current = await findWebstoreByIdRepo(id, userId);
  if (!current) {
    throw new Error("Webstore not found.");
  }

  if (data.storeName && data.storeName.trim() !== current.storeName) {
    const duplicate = await findWebstoreByNameRepo(data.storeName, userId);
    if (duplicate && duplicate.id !== id) {
      const error = new Error(`Webstore with name "${data.storeName}" already exists.`);
      error.statusCode = 409;
      throw error;
    }
  }

  // Validate parent-child relationship changes
  const newParentOrChild = data.parentOrChild !== undefined ? data.parentOrChild : current.parentOrChild;
  const newParentWebstoreId = data.parentWebstoreId !== undefined ? data.parentWebstoreId : current.parentWebstoreId;
  const newMarketplaceName = data.marketplaceName || current.marketplaceName;

  if (newParentOrChild === "Child") {
    // Child must have a parent
    if (!newParentWebstoreId || !newParentWebstoreId.trim()) {
      const error = new Error("Child webstore must be associated with a Parent webstore. Please select a parent.");
      error.statusCode = 400;
      throw error;
    }

    // Verify parent exists and is actually a Parent
    const parentStore = await findWebstoreByIdRepo(newParentWebstoreId, userId);
    if (!parentStore) {
      const error = new Error("Selected parent webstore does not exist.");
      error.statusCode = 400;
      throw error;
    }

    if (parentStore.parentOrChild !== "Parent") {
      const error = new Error("A Child webstore cannot be selected as a parent. Please select a Parent webstore.");
      error.statusCode = 400;
      throw error;
    }

    // Verify same marketplace
    if (parentStore.marketplaceName !== newMarketplaceName) {
      const error = new Error(`Child webstore must belong to the same marketplace as its parent (${parentStore.marketplaceName}).`);
      error.statusCode = 400;
      throw error;
    }

    // Prevent selecting itself or creating circular references
    if (newParentWebstoreId === id) {
      const error = new Error("A webstore cannot be its own parent.");
      error.statusCode = 400;
      throw error;
    }
  } else if (newParentOrChild === "Parent") {
    // Parent cannot have a parent
    if (newParentWebstoreId) {
      const error = new Error("A Parent webstore cannot be associated with another Parent.");
      error.statusCode = 400;
      throw error;
    }
  }

  const payload = { ...data };
  if (payload.marketplaceLogo !== undefined) {
    payload.marketplaceLogo = await resolveMarketplaceLogoToNasUrl(
      payload.marketplaceLogo,
      payload.marketplaceName || current.marketplaceName,
      "logo"
    );
  }
  if (payload.marketplaceAvtar !== undefined) {
    payload.marketplaceAvtar = await resolveMarketplaceLogoToNasUrl(
      payload.marketplaceAvtar,
      payload.marketplaceName || current.marketplaceName,
      "avtar"
    );
  }

  const updated = await updateWebstoreRepo(id, userId, payload);
  await syncEmptyMarketPlaceAllInfoRepo(payload).catch(() => {});
  return updated;
};

export const toggleWebstoreStatusService = async (id, userId) => {
  return await toggleWebstoreStatusRepo(id, userId);
};

export const deleteWebstoreService = async (id, userId) => {
  const current = await findWebstoreByIdRepo(id, userId);
  if (!current) {
    throw new Error("Webstore not found.");
  }

  // Prevent deletion if this is a Parent with active Child webstores
  if (current.parentOrChild === "Parent") {
    const hasChildren = await checkChildWebstoresExistRepo(id, userId);
    if (hasChildren) {
      const error = new Error("Cannot delete a Parent webstore that has associated Child webstores. Please delete or reassign child webstores first.");
      error.statusCode = 400;
      throw error;
    }
  }

  return await deleteWebstoreRepo(id, userId);
};

export const testSpapiConnectionService = async ({
  spClientId,
  spClientSecret,
  refreshToken,
}) => {
  if (!spClientId || !spClientSecret || !refreshToken) {
    throw new Error(
      "Client ID, Client Secret, and Refresh Token are all required to test Amazon SP-API."
    );
  }

  try {
    const axios = (await import("axios")).default;
    const params = new URLSearchParams();
    params.append("grant_type", "refresh_token");
    params.append("client_id", spClientId.trim());
    params.append("client_secret", spClientSecret.trim());
    params.append("refresh_token", refreshToken.trim());

    const response = await axios.post(
      "https://api.amazon.com/auth/o2/token",
      params.toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        timeout: 10000,
      }
    );

    if (response.data && response.data.access_token) {
      return {
        connected: true,
        message: "Successfully verified Amazon SP-API credentials! Valid LWA token obtained.",
        tokenType: response.data.token_type,
        expiresIn: response.data.expires_in,
      };
    }

    throw new Error("Unexpected response from Amazon auth service.");
  } catch (err) {
    const amazonError =
      err.response?.data?.error_description ||
      err.response?.data?.error ||
      err.message;
    throw new Error(`Amazon SP-API verification failed: ${amazonError}`);
  }
};

export const getParentWebstoresService = async (userId, marketplaceName) => {
  return await findParentWebstoresRepo(userId, marketplaceName);
};

