import prisma from "../config/prisma.js";
import { colorRename } from "../utils/colorRename.js";
import {
  DEFAULT_PRODUCT_CATEGORIES,
  RETIRED_DEFAULT_PRODUCT_CATEGORIES,
} from "../constants/productCategories.js";
import { getIO } from "../socket/socket.js";
import { getWorkspaceDropdownManagementMode } from "./clientConfiguration.service.js";
import {
  findClientConfigByWorkspaceId,
  upsertClientConfigByWorkspaceId,
} from "../repositories/clientConfiguration.repository.js";
import {
  deleteRackStructureFromSettingMaster,
  renameRackStructureFromSettingMaster,
  syncSettingMasterRacks,
  upsertRackStructureFromSettingMaster,
} from "../repositories/rackStructure.repository.js";

export const EXCLUDED_FIELDS = new Set(["__field_initialized__"]);

export const emitSettingMastersSync = (userId, payload = {}) => {
  try {
    const normalized = payload.field ? normalizeFieldKey(payload.field) : undefined;
    const eventPayload = { ...payload, field: normalized, timestamp: Date.now() };
    if (userId) {
      getIO().to(`user:${userId}`).emit("setting_masters:updated", eventPayload);
    } else {
      getIO().emit("setting_masters:updated", eventPayload);
    }
  } catch (err) {
    console.debug("[SettingMasters] Socket emit skipped:", err?.message);
  }
};

export const getFieldAliases = (key) => {
  const norm = normalizeFieldKey(key);
  const raw = String(key || "").trim().toLowerCase();
  const aliasMap = {
    color: ["color", "colour", "colours"],
    category: ["category", "productcategory"],
    subcategory: ["subcategory", "productsubcategory"],
    brand: ["brand", "brandname"],
    company: ["company", "companyname"],
    department: ["department", "userdepartment"],
    size: ["size", "sizes", "sizelist"],
    gstrate: ["gstrate", "gst"],
    rackaddress: ["rackaddress", "rack"],
  };
  const set = new Set([norm, raw, ...(aliasMap[norm] || [])].filter(Boolean));
  return Array.from(set);
};

const checkSettingMastersEditable = async (userId) => {
  // Setting Masters is accessible for configuration in both modes.
  // In "SETTING_MASTERS" mode, only Setting Masters can add/edit options (forms "+ Other" disabled).
  // In "FORM_OTHER" mode, both Setting Masters and forms can add/edit options and reflect instantly.
  return true;
};

// Normalize any field key to standard alphanumeric lowercase
export const normalizeFieldKey = (key) => {
  const clean = String(key || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean === "productcategory") return "category";
  if (clean === "productsubcategory") return "subcategory";
  if (clean === "colour" || clean === "colours") return "color";
  if (clean === "brandname") return "brand";
  if (clean === "companyname") return "company";
  if (clean === "userdepartment") return "department";
  if (clean === "sizes" || clean === "sizelist") return "size";
  if (clean === "gst") return "gstrate";
  return clean;
};

// Comprehensive mapping of known normalized field keys to clean human labels
export const KNOWN_FIELD_LABELS = {
  // Products & Materials Dropdowns (with "+ Other" support)
  color: "Color",
  category: "Product Category",
  subcategory: "Product Sub Category",
  materialcategory: "Material Category",
  materialsubcategory: "Material Sub-Category",
  manufacturinggroup: "Manufacturing Group",
  foruse: "For Use",
  costapplyingmode: "Cost Applying Mode",
  purchasetype: "Purchase Type",
  issuemode: "Issue Mode",
  consumptionmode: "Consumption Mode",
  brand: "Brand Name",
  unit: "Unit",
  size: "Size List",
  gender: "Gender",
  rackaddress: "Rack Address",
  availability: "Availability",
  gstrate: "GST Rate (%)",
  referenceparty: "Reference Party",
  marketplace: "Marketplace",

  // User Management & Company Dropdowns (with "+ Other" support)
  company: "Company Name",
  department: "Department",
  businesstype: "Business Type",
  tradecategory: "Trade Category",
  designation: "Designation",
  employeedesignation: "Employee Designation",
  salarytype: "Salary Type",
  workerprocess: "Worker Process",
  branch: "Branch",
  bloodgroup: "Blood Group",

  // Ledger Book & Accounting Dropdowns (with "+ Other" support)
  ledgergroup: "Ledger Group",
  balancetype: "Balance Type",
  accounttype: "Account Type",
  considerinpnl: "Consider In P&L",

  // Sales & Purchase Challan Dropdowns (with "+ Other" support)
  challanfor: "Challan For",
  stockin: "Stock In",
  stockoutfrom: "Stock Out From",

  // Financial & General Accounting Masters (Setting Masters UI)
  advertisement: "Advertisement",
  agentbrokercontractor: "Agent/Broker/Contractor",
  bankac: "Bank A/C",
  basketgroups: "Basket Groups",
  baskets: "Baskets",
  buildings: "Buildings",
  capitalac: "Capital A/C",
  cashac: "Cash A/C",
  closingstock: "Closing Stock",
  dutiesandtaxes: "Duties And Taxes",
  employee: "Employee",
  expenseac: "Expense A/C",
  expenseacpnl: "Expense A/C (P & L)",
};

// Smart Humanizer that dynamically formats any camelCase, PascalCase, snake_case,
// or fused lowercase field key into a pristine human-readable title
export const humanizeFieldKey = (rawKey) => {
  if (!rawKey) return "";
  const norm = normalizeFieldKey(rawKey);
  if (KNOWN_FIELD_LABELS[norm]) return KNOWN_FIELD_LABELS[norm];

  // 1. Separate camelCase, PascalCase, snake_case, kebab-case
  let spaced = String(rawKey)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();

  // 2. If it's still a fused all-lowercase word, segment using common inventory/business vocabulary
  if (!spaced.includes(" ") && /^[a-z0-9]+$/i.test(spaced)) {
    const knownWords = [
      "subcategory", "manufacturing", "category", "group", "cost", "applying", "mode",
      "issue", "consumption", "purchase", "type", "for", "use", "reference", "party",
      "rack", "address", "gst", "rate", "brand", "unit", "size", "gender", "color",
      "business", "trade", "account", "head", "employee", "designation", "salary",
      "worker", "process", "branch", "blood", "company", "department", "role",
      "challan", "stock", "out", "from", "in", "balance", "consider", "pnl",
      "advertisement", "agent", "broker", "contractor", "bank", "basket", "baskets",
      "building", "buildings", "capital", "cash", "closing", "duties", "taxes", "tax",
      "expense", "partner", "courier", "warehouse", "zone", "status", "order",
      "package", "packages", "pack", "packing", "item", "vendor", "customer",
      "payment", "gateway", "shipping", "delivery", "carrier", "transport"
    ];
    knownWords.sort((a, b) => b.length - a.length);

    let remaining = spaced.toLowerCase();
    const segments = [];
    while (remaining.length > 0) {
      const match = knownWords.find((w) => remaining.startsWith(w));
      if (match) {
        segments.push(match);
        remaining = remaining.slice(match.length);
      } else {
        segments.push(remaining);
        break;
      }
    }
    if (segments.length > 1) {
      spaced = segments.join(" ");
    }
  }

  // 3. Title-case words while preserving standard business acronyms
  return spaced
    .split(/\s+/)
    .map((word) => {
      const wLower = word.toLowerCase();
      if (wLower === "gst") return "GST";
      if (wLower === "ac") return "A/C";
      if (wLower === "pnl") return "(P & L)";
      if (wLower === "dr") return "Dr";
      if (wLower === "cr") return "Cr";
      if (wLower === "id") return "ID";
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ")
    .trim();
};

// Built-in registry of all form "+ Other" dropdowns across all pages with normalized lowercase keys
export const BUILTIN_OTHER_DROPDOWNS = {
  // --- 1. Products & Materials Dropdowns ---
  color: {
    label: "Color",
    defaults: [
      "White", "Black", "Green", "Red", "Sky-blue", "Cream", "Pink", "Maroon",
      "Blue", "Navy blue", "Gold", "Clear", "Silver", "Brown", "Teal",
      "Magenta", "Yellow", "Grey", "Charcoal", "Beige", "Olive", "Orange", "Purple"
    ],
  },
  category: {
    label: "Product Category",
    defaults: DEFAULT_PRODUCT_CATEGORIES,
  },
  subcategory: {
    label: "Product Sub Category",
    defaults: [
      "Pant", "Cargo", "Top", "T-Shirt", "Trousers", "Jeans", "Shirt",
      "Kurti", "Kurta", "Dress", "Tank Top", "Crop Top", "Skirt",
      "Saree", "Lehenga", "Jacket", "Hoodie", "Sweatshirt", "Blazer",
      "Shorts", "Leggings", "Palazzo", "Track Pant", "Jogger", "Co-ord Set",
      "Jumpsuit", "Ethnic Wear", "Nightwear", "Innerwear", "Sneakers", "Sandals"
    ],
  },
  materialcategory: {
    label: "Material Category",
    defaults: [
      "Fabric", "Packaging", "Office Use", "DTF Logo", "Paper", "Bags", "Sample Fabric", "Trims", "Accessories"
    ],
  },
  materialsubcategory: {
    label: "Material Sub-Category",
    defaults: [
      "A4 Paper", "Amazon Bags", "Box", "Polybag", "Label", "Tag", "Thread", "Zipper", "Button"
    ],
  },
  manufacturinggroup: {
    label: "Manufacturing Group",
    defaults: [
      "Fabric", "Trim", "Packaging", "Accessory", "Stationery", "Service", "Consumables",
      "Raw Material", "Semi-Finished Goods", "Finished Goods", "Packing Material", "Trims & Accessories"
    ],
  },
  foruse: {
    label: "For Use",
    defaults: [
      "Amazon Packing Office",
      "Factory Production",
      "Sample Development",
      "Office Administration",
      "Retail Store",
      "Warehouse"
    ],
  },
  costapplyingmode: {
    label: "Cost Applying Mode",
    defaults: ["Weighted Average", "Average Cost", "FIFO", "LIFO", "Standard Cost", "Last Purchase Rate", "Last Purchase Price"],
  },
  purchasetype: {
    label: "Purchase Type",
    defaults: ["Regular Purchase", "Domestic", "Import", "Inter-State", "Local", "Job Work", "Sample", "Direct"],
  },
  issuemode: {
    label: "Issue Mode",
    defaults: ["FIFO", "LIFO", "Batch Wise", "Direct", "Manual", "Direct Consumption"],
  },
  consumptionmode: {
    label: "Consumption Mode",
    defaults: ["Direct", "Job Work", "BOM Based", "Manual", "Order Wise", "Batch Wise", "Periodic", "Standard BOM"],
  },
  brand: {
    label: "Brand Name",
    defaults: [],
  },
  unit: {
    label: "Unit",
    defaults: ["Pcs", "Set", "Box", "Dozen", "Meter", "Mtr", "Pair", "Kg", "Pics", "Gsm", "Yards", "Roll", "Packet"],
  },
  size: {
    label: "Size List",
    defaults: ["XS", "S", "M", "L", "XL", "XXL", "4XL", "28", "30", "32", "34", "36", "38", "40", "42", "44", "46", "48"],
  },
  gender: {
    label: "Gender",
    defaults: ["Man", "Women", "Boy", "Girl", "Unisex"],
  },
  rackaddress: {
    label: "Rack Address",
    defaults: [],
  },
  availability: {
    label: "Availability",
    defaults: ["Public", "Private", "Semi-Private", "Wholesale"],
  },
  gstrate: {
    label: "GST Rate (%)",
    defaults: ["0%", "5%", "12%", "18%", "28%", "40%"],
  },
  referenceparty: {
    label: "Reference Party",
    defaults: [],
  },
  marketplace: {
    label: "Marketplace",
    defaults: ["All", "Myntra", "Amazon", "Flipkart"],
  },

  // --- 2. Organization, User & Company Dropdowns ---
  company: {
    label: "Company Name",
    defaults: [],
  },
  department: {
    label: "Department",
    defaults: [
      "Admin", "Cutting", "Stitching", "Finishing", "Store", "Inventory",
      "Accounts", "Marketing & Sales", "Maintenance", "HR", "Computer Operator",
      "Production [Overall]", "Production [Sub-Stitching]", "Sales & Dispatched"
    ],
  },
  businesstype: {
    label: "Business Type",
    defaults: [
      "Individual / Proprietor",
      "Company",
      "Firm / Partnership",
      "Hindu Undivided Family (HUF)",
      "Association of Persons (AOP)",
      "Body of Individuals (BOI)",
      "Trust",
      "Local Authority",
      "Artificial Juridical Person",
      "Government",
      "Properiter",
      "Partnership",
      "Private Limited",
      "Public Limited",
      "LLP",
      "Individual",
    ],
  },
  tradecategory: {
    label: "Trade Category",
    defaults: ["Manufacturing", "Wholesale", "Retail", "Service", "E-Commerce"],
  },
  designation: {
    label: "Designation",
    defaults: ["Admin", "Master", "Computer Operator", "Manager", "Supervisor", "Staff", "Helper"],
  },
  employeedesignation: {
    label: "Employee Designation",
    defaults: ["Admin", "Master", "Computer Operator", "Manager", "Supervisor", "Staff", "Helper"],
  },
  salarytype: {
    label: "Salary Type",
    defaults: ["Salaried", "Daily Wage", "Piece Rate", "Hourly"],
  },
  workerprocess: {
    label: "Worker Process",
    defaults: ["Cutting", "Embroidery", "Stitching", "Ironing", "Finishing", "Packing"],
  },
  branch: {
    label: "Branch",
    defaults: ["JAY BHAVANI FASHION - Sachin", "JAY BHAVANI FASHION - Head Office", "Main Branch"],
  },
  bloodgroup: {
    label: "Blood Group",
    defaults: ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"],
  },

  // --- 3. Ledger Book, Accounts & Challan Dropdowns ---
  ledgergroup: {
    label: "Ledger Group",
    defaults: [
      "Other Material",
      "Other Material URD",
      "Courier Exp",
      "Milgin",
      "Office Exp",
      "Petrol-Diesel Exp.",
      "Rent Exp",
      "Repair And Maitenance Exp",
      "Salary Exp",
      "Sundry Debtors",
      "Sundry Creditors",
      "Direct Expenses",
      "Indirect Expenses",
      "Sales Accounts",
    ],
  },
  balancetype: {
    label: "Balance Type",
    defaults: ["Dr", "Cr"],
  },
  accounttype: {
    label: "Account Type",
    defaults: ["Current", "Savings", "Cash Credit", "Overdraft"],
  },
  considerinpnl: {
    label: "Consider In P&L",
    defaults: ["Yes", "No"],
  },
  challanfor: {
    label: "Challan For",
    defaults: ["Purchase", "Borrow (Uchhina)", "Sales", "Return", "Sample", "Job Work"],
  },
  stockin: {
    label: "Stock In",
    defaults: ["General"],
  },
  stockoutfrom: {
    label: "Stock Out From",
    defaults: ["General"],
  },

  // --- 4. Financial & Setting Masters Reference Heads ---
  advertisement: {
    label: "Advertisement",
    defaults: ["Advertisement", "Marketing Ads", "Influencer Promos", "Print Media"],
  },
  agentbrokercontractor: {
    label: "Agent/Broker/Contractor",
    defaults: ["Direct Agent", "Broker Commission", "Third-Party Contractor"],
  },
  bankac: {
    label: "Bank A/C",
    defaults: ["HDFC Bank", "State Bank of India", "ICICI Bank", "Kotak Mahindra", "Axis Bank"],
  },
  basketgroups: {
    label: "Basket Groups",
    defaults: ["Standard Baskets", "Premium Assortments", "Promotional Packs"],
  },
  baskets: {
    label: "Baskets",
    defaults: ["Basket A", "Basket B", "Hamper 1", "Gift Set B"],
  },
  buildings: {
    label: "Buildings",
    defaults: ["Head Office", "Unit 1 - Sachin GIDC", "Surat Warehouse", "Factory Floor 2"],
  },
  capitalac: {
    label: "Capital A/C",
    defaults: ["Partner Capital", "Equity Capital", "Shareholder Equity"],
  },
  cashac: {
    label: "Cash A/C",
    defaults: ["Main Cash Drawer", "Petty Cash", "Floor Register"],
  },
  closingstock: {
    label: "Closing Stock",
    defaults: ["Raw Material Closing", "Finished Goods Closing", "WIP Stock"],
  },
  dutiesandtaxes: {
    label: "Duties And Taxes",
    defaults: ["GST Output (CGST/SGST/IGST)", "GST Input (ITC)", "TDS Payable", "TCS", "Customs Duty"],
  },
  employee: {
    label: "Employee",
    defaults: ["Salaried Employees", "Daily Wage Workers", "Contractors"],
  },
  expenseac: {
    label: "Expense A/C",
    defaults: ["Office Expense", "Freight & Cartage", "Utilities", "Rent", "Maintenance"],
  },
  expenseacpnl: {
    label: "Expense A/C (P & L)",
    defaults: ["Depreciation", "Bad Debts", "Legal & Professional Charges", "Audit Fees"],
  },
};

const getBuiltinVersionSignature = () => {
  return Object.entries(BUILTIN_OTHER_DROPDOWNS)
    .map(([k, v]) => `${normalizeFieldKey(k)}:${(v.defaults || []).join("|")}`)
    .join(";");
};

const getConfigDataObj = async (userId) => {
  const config = await findClientConfigByWorkspaceId(userId).catch(() => null);
  return (config?.configurationData && typeof config.configurationData === "object")
    ? { ...config.configurationData }
    : {};
};

const saveConfigDataObj = async (userId, cfgData) => {
  await upsertClientConfigByWorkspaceId(
    userId,
    { configurationData: cfgData },
    userId
  ).catch(() => null);
};

export const getDeletedDefaultsMap = async (userId) => {
  const cfgData = await getConfigDataObj(userId);
  const raw = cfgData.deletedDefaultOptions;
  const map = new Map();
  if (raw && typeof raw === "object") {
    for (const [k, arr] of Object.entries(raw)) {
      const norm = normalizeFieldKey(k);
      if (Array.isArray(arr)) {
        map.set(
          norm,
          new Set(arr.map((v) => String(v || "").trim().toLowerCase()).filter(Boolean))
        );
      }
    }
  }
  return map;
};

/**
 * Checks whether Setting Master defaults have been seeded at the current version
 */
export const isWorkspaceDefaultsSeeded = async (userId) => {
  if (!userId) return false;
  try {
    const cfgData = await getConfigDataObj(userId);
    if (cfgData.syncedBuiltinVersion === getBuiltinVersionSignature()) {
      return true;
    }
  } catch (err) {
    console.warn("isWorkspaceDefaultsSeeded check error:", err.message);
  }
  return false;
};

/**
 * Syncs all built-in defaults into DropdownOption per field without duplicating case variants
 * or resurrecting options explicitly deleted by the user.
 */
export const seedAllSettingMasterDefaultsService = async (userId, { force = false } = {}) => {
  if (!userId) return { success: false, count: 0 };

  // Purge legacy marker/tombstone rows while migrating any legacy __DELETED__ values into deletedDefaultOptions
  const cfgData = await getConfigDataObj(userId);
  const deletedMap = {
    ...(cfgData.deletedDefaultOptions && typeof cfgData.deletedDefaultOptions === "object"
      ? cfgData.deletedDefaultOptions
      : {}),
  };
  const syncedFieldsMap = {
    ...(cfgData.syncedFieldDefaults && typeof cfgData.syncedFieldDefaults === "object"
      ? cfgData.syncedFieldDefaults
      : {}),
  };

  if (force) {
    Object.keys(deletedMap).forEach((k) => {
      deletedMap[k] = [];
    });
  } else {
    try {
      const legacyTombstones = await prisma.dropdownOption.findMany({
        where: { userId, label: "__DELETED__" },
        select: { id: true, field: true, value: true },
      });
      if (legacyTombstones.length > 0) {
        for (const t of legacyTombstones) {
          const nf = normalizeFieldKey(t.field);
          const list = new Set((deletedMap[nf] || []).map((x) => String(x).toLowerCase()));
          if (t.value) list.add(t.value.trim().toLowerCase());
          deletedMap[nf] = Array.from(list);
        }
        await prisma.dropdownOption.deleteMany({
          where: { id: { in: legacyTombstones.map((t) => t.id) } },
        });
      }
    } catch {}
  }

  await prisma.dropdownOption.deleteMany({
    where: { field: "__field_initialized__" },
  }).catch(() => {});

  const currentVersion = getBuiltinVersionSignature();
  if (!force && cfgData.syncedBuiltinVersion === currentVersion) {
    return { success: true, count: 0, message: "Already up to date" };
  }

  const existingAll = await prisma.dropdownOption.findMany({
    where: { userId, NOT: { field: { in: Array.from(EXCLUDED_FIELDS) } } },
    select: { field: true, value: true },
  }).catch(() => []);

  const existingByField = new Map();
  existingAll.forEach((row) => {
    const nf = normalizeFieldKey(row.field);
    if (!existingByField.has(nf)) existingByField.set(nf, new Set());
    if (row.value) existingByField.get(nf).add(row.value.trim().toLowerCase());
  });

  let seededCount = 0;
  const rowsToCreate = [];

  for (const [fieldKey, config] of Object.entries(BUILTIN_OTHER_DROPDOWNS)) {
    const normField = normalizeFieldKey(fieldKey);
    if (EXCLUDED_FIELDS.has(normField)) continue;
    const defaults = config.defaults || [];
    const fieldSig = defaults.join("|");
    if (!force && syncedFieldsMap[normField] === fieldSig) continue;

    const existingSet = existingByField.get(normField) || new Set();
    const deletedSet = new Set(
      (deletedMap[normField] || []).map((x) => String(x).toLowerCase())
    );

    for (const defVal of defaults) {
      const defLower = defVal.trim().toLowerCase();
      if (!defLower || existingSet.has(defLower) || (!force && deletedSet.has(defLower))) {
        continue;
      }
      existingSet.add(defLower);
      rowsToCreate.push({
        userId,
        field: normField,
        value: defVal,
        label: defVal,
        isActive: true,
      });
      seededCount++;
    }
    existingByField.set(normField, existingSet);
    syncedFieldsMap[normField] = fieldSig;
  }

  if (rowsToCreate.length > 0) {
    await prisma.dropdownOption.createMany({
      data: rowsToCreate,
      skipDuplicates: true,
    }).catch(() => {});
  }

  await saveConfigDataObj(userId, {
    ...cfgData,
    deletedDefaultOptions: deletedMap,
    syncedFieldDefaults: syncedFieldsMap,
    syncedBuiltinVersion: currentVersion,
    settingMastersSeeded: true,
    settingMastersSeededAt: new Date().toISOString(),
  });

  return { success: true, count: seededCount };
};

/**
 * Dynamically fetches all Field Groups (Strictly deduplicated via normalized keys)
 */
export const getFieldGroupsService = async (userId) => {
  await seedAllSettingMasterDefaultsService(userId).catch(() => {});
  await syncSettingMasterRacks(userId).catch(() => {});

  let dbFields = [];
  try {
    const distinct = await prisma.dropdownOption.findMany({
      where: {
        userId,
        NOT: { field: { in: Array.from(EXCLUDED_FIELDS) } },
      },
      select: { field: true },
      distinct: ["field"],
    });
    dbFields = distinct.map((d) => d.field);
  } catch (err) {
    console.error("Error querying distinct fields from DB:", err);
  }

  let userOptions = [];
  try {
    userOptions = await prisma.dropdownOption.findMany({
      where: {
        userId,
        NOT: { field: { in: Array.from(EXCLUDED_FIELDS) } },
      },
      select: { id: true, field: true, value: true, label: true, isActive: true },
    });
  } catch (err) {
    console.error("Error fetching user options:", err);
  }

  // Case-insensitive deduplicated options per normalized field
  const userOptionsByField = new Map();
  const seenPerField = new Map();
  userOptions.forEach((opt) => {
    if (opt.label === "__DELETED__") return;
    const norm = normalizeFieldKey(opt.field);
    if (EXCLUDED_FIELDS.has(norm)) return;
    if (!userOptionsByField.has(norm)) {
      userOptionsByField.set(norm, []);
      seenPerField.set(norm, new Set());
    }
    const valKey = String(opt.value || "").trim().toLowerCase();
    if (!valKey || seenPerField.get(norm).has(valKey)) return;
    seenPerField.get(norm).add(valKey);
    userOptionsByField.get(norm).push(opt);
  });

  const fieldKeyMap = new Map();
  Object.keys(BUILTIN_OTHER_DROPDOWNS).forEach((key) => {
    const norm = normalizeFieldKey(key);
    if (EXCLUDED_FIELDS.has(norm)) return;
    fieldKeyMap.set(norm, {
      field: key,
      label: BUILTIN_OTHER_DROPDOWNS[key].label,
      defaults: BUILTIN_OTHER_DROPDOWNS[key].defaults,
    });
  });

  dbFields.forEach((dbField) => {
    const norm = normalizeFieldKey(dbField);
    if (EXCLUDED_FIELDS.has(norm)) return;
    if (!fieldKeyMap.has(norm)) {
      fieldKeyMap.set(norm, {
        field: dbField,
        label: humanizeFieldKey(dbField),
        defaults: [],
      });
    }
  });

  const groups = Array.from(fieldKeyMap.entries())
    .filter(([normKey]) => !EXCLUDED_FIELDS.has(normKey))
    .map(([normKey, config]) => {
      const customForField = userOptionsByField.get(normKey) || [];
      return {
        id: config.field,
        field: config.field,
        label: config.label,
        totalCount: customForField.length,
        activeCount: customForField.filter((o) => o.isActive !== false).length,
      };
    });

  groups.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
  );
  groups.forEach((g, idx) => {
    g.no = idx + 1;
  });

  return groups;
};

/**
 * Ensures built-in default values for a specific field group are present in DB
 * (skipping any values the user explicitly deleted).
 */
export const ensureFieldDefaultsInDb = async (userId, field) => {
  if (!userId || !field) return;
  const normField = normalizeFieldKey(field);
  if (EXCLUDED_FIELDS.has(normField)) return;

  const builtin = BUILTIN_OTHER_DROPDOWNS[normField];
  if (!builtin || !builtin.defaults || builtin.defaults.length === 0) return;

  try {
    const cfgData = await getConfigDataObj(userId);
    const fieldSig = builtin.defaults.join("|");
    if (cfgData.syncedFieldDefaults?.[normField] === fieldSig) {
      return;
    }

    const aliases = getFieldAliases(normField);
    const existingRows = await prisma.dropdownOption.findMany({
      where: { userId, field: { in: aliases, mode: "insensitive" } },
      select: { id: true, value: true, label: true },
    }).catch(() => []);

    const deletedSet = new Set(
      (cfgData.deletedDefaultOptions?.[normField] || []).map((v) => String(v).toLowerCase())
    );
    const existingSet = new Set();

    for (const r of existingRows) {
      if (r.label === "__DELETED__") {
        if (r.value) deletedSet.add(r.value.trim().toLowerCase());
        await prisma.dropdownOption.delete({ where: { id: r.id } }).catch(() => {});
      } else if (r.value) {
        existingSet.add(r.value.trim().toLowerCase());
      }
    }

    const toInsert = [];
    for (const defVal of builtin.defaults) {
      const defLower = defVal.trim().toLowerCase();
      if (!defLower || existingSet.has(defLower) || deletedSet.has(defLower)) continue;
      existingSet.add(defLower);
      toInsert.push({
        userId,
        field: normField,
        value: defVal,
        label: defVal,
        isActive: true,
      });
    }

    if (toInsert.length > 0) {
      await prisma.dropdownOption.createMany({
        data: toInsert,
        skipDuplicates: true,
      }).catch(() => {});
    }

    const nextDeletedMap = {
      ...(cfgData.deletedDefaultOptions && typeof cfgData.deletedDefaultOptions === "object"
        ? cfgData.deletedDefaultOptions
        : {}),
      [normField]: Array.from(deletedSet),
    };
    const nextSyncedFields = {
      ...(cfgData.syncedFieldDefaults && typeof cfgData.syncedFieldDefaults === "object"
        ? cfgData.syncedFieldDefaults
        : {}),
      [normField]: fieldSig,
    };

    await saveConfigDataObj(userId, {
      ...cfgData,
      deletedDefaultOptions: nextDeletedMap,
      syncedFieldDefaults: nextSyncedFields,
    });
  } catch (err) {
    console.error(`ensureFieldDefaultsInDb error for ${normField}:`, err.message);
  }
};

/**
 * Fetches all options for a specific field group
 */
export const getFieldOptionsService = async (userId, field) => {
  if (!field) throw new Error("Field parameter is required");
  const normField = normalizeFieldKey(field);
  if (EXCLUDED_FIELDS.has(normField)) {
    return [];
  }

  await ensureFieldDefaultsInDb(userId, normField);
  if (normField === "rackaddress" || normField === "rack") {
    await syncSettingMasterRacks(userId).catch(() => {});
  }

  const builtin = BUILTIN_OTHER_DROPDOWNS[normField];
  const defaults = builtin ? builtin.defaults : [];
  const aliases = getFieldAliases(normField);

  let dbOptions = [];
  try {
    dbOptions = await prisma.dropdownOption.findMany({
      where: {
        userId,
        field: { in: aliases, mode: "insensitive" },
        NOT: { field: { in: Array.from(EXCLUDED_FIELDS) } },
      },
      orderBy: { createdAt: "asc" },
    });
  } catch (err) {
    console.error(`Failed to fetch options for field ${field}:`, err.message);
  }

  const merged = [];
  const seenValues = new Set();

  (dbOptions || []).forEach((dbOpt) => {
    if (dbOpt.label === "__DELETED__") return;
    if (EXCLUDED_FIELDS.has(normalizeFieldKey(dbOpt.field))) return;
    const valKey = String(dbOpt.value || "").trim().toLowerCase();
    if (!valKey || seenValues.has(valKey)) return;
    if (normField === "category" && RETIRED_DEFAULT_PRODUCT_CATEGORIES.has(valKey)) return;
    seenValues.add(valKey);
    merged.push({
      id: dbOpt.id,
      field: normField,
      value: dbOpt.value,
      label: dbOpt.label || dbOpt.value,
      isActive: dbOpt.isActive !== false,
      isDefault: defaults.some((d) => d.toLowerCase() === valKey),
      createdAt: dbOpt.createdAt,
    });
  });

  // Group into default options and newly added (custom) options
  const defaultItems = merged.filter((item) => item.isDefault);
  const newlyAddedItems = merged.filter((item) => !item.isDefault);

  // Default values sorted A to Z
  defaultItems.sort((a, b) =>
    (a.label || a.value).localeCompare(b.label || b.value, undefined, {
      sensitivity: "base",
      numeric: true,
    })
  );

  // Newly added values placed at the LAST, ordered by creation time
  newlyAddedItems.sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB) return timeA - timeB;
    return (a.label || a.value).localeCompare(b.label || b.value, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });

  const finalOrdered = [...defaultItems, ...newlyAddedItems];
  finalOrdered.forEach((item, index) => {
    item.no = index + 1;
  });

  return finalOrdered;
};

/**
 * Shared case-insensitive, normalized upsert for dropdown options across all modules.
 * Prevents case-variant duplicates and respects deleted defaults when respectDeleted=true.
 */
export const upsertUniqueDropdownOption = async (
  userId,
  { field, value, label, respectDeleted = false, emitSync = false } = {}
) => {
  if (!userId || !field || !value) return null;
  const normField = normalizeFieldKey(field);
  if (!normField || EXCLUDED_FIELDS.has(normField)) return null;

  const cleanValue = String(value).trim();
  const cleanLabel = label ? String(label).trim() : cleanValue;
  if (!cleanValue) return null;

  await ensureFieldDefaultsInDb(userId, normField);
  if (normField === "rackaddress" || normField === "rack") {
    await syncSettingMasterRacks(userId).catch(() => {});
  }

  // Respect user's Setting Master deletion when saving existing entities
  if (respectDeleted) {
    const deletedMap = await getDeletedDefaultsMap(userId);
    const deletedSet = deletedMap.get(normField);
    if (deletedSet && deletedSet.has(cleanValue.toLowerCase())) {
      return null;
    }
  } else {
    // Explicit user creation (+ Other or Setting Masters + Add): clear deleted marker
    try {
      const cfgData = await getConfigDataObj(userId);
      const deletedArr = cfgData.deletedDefaultOptions?.[normField];
      if (Array.isArray(deletedArr)) {
        const lower = cleanValue.toLowerCase();
        const filtered = deletedArr.filter((x) => String(x).toLowerCase() !== lower);
        if (filtered.length !== deletedArr.length) {
          await saveConfigDataObj(userId, {
            ...cfgData,
            deletedDefaultOptions: {
              ...cfgData.deletedDefaultOptions,
              [normField]: filtered,
            },
          });
        }
      }
    } catch {}
  }

  const aliases = getFieldAliases(normField);
  const existing = await prisma.dropdownOption.findFirst({
    where: {
      userId,
      field: { in: aliases, mode: "insensitive" },
      OR: [
        { value: { equals: cleanValue, mode: "insensitive" } },
        { label: { equals: cleanValue, mode: "insensitive" } },
      ],
    },
  }).catch(() => null);

  let savedRecord;
  if (existing) {
    if (existing.label === "__DELETED__" && respectDeleted) {
      return null;
    }
    savedRecord = await prisma.dropdownOption.update({
      where: { id: existing.id },
      data: {
        label: existing.label === "__DELETED__" ? cleanLabel : (cleanLabel || existing.label),
        isActive: true,
      },
    });
  } else {
    savedRecord = await prisma.dropdownOption.create({
      data: {
        userId,
        field: normField,
        value: cleanValue,
        label: cleanLabel,
        isActive: true,
      },
    });
  }

  if (emitSync) {
    emitSettingMastersSync(userId, {
      action: "create",
      field: normField,
      value: savedRecord.value,
      label: savedRecord.label || savedRecord.value,
    });
  }

  return savedRecord;
};

/**
 * Adds a new option to a field group
 */
export const createOptionService = async (userId, { field, value, label }) => {
  await checkSettingMastersEditable(userId);
  if (!field || !value) throw new Error("Field and value are required");
  const created = await upsertUniqueDropdownOption(userId, {
    field,
    value,
    label,
    respectDeleted: false,
    emitSync: true,
  });
  const normField = normalizeFieldKey(field);
  if (normField === "rackaddress" || normField === "rack") {
    await upsertRackStructureFromSettingMaster(userId, created?.value || value).catch(() => {});
  }
  return created;
};

/**
 * Cascades an option update/rename to all existing entity records in DB
 */
export const cascadeUpdateRecords = async (userId, normField, oldValue, newValue) => {
  if (!oldValue || !newValue || oldValue.trim() === newValue.trim()) return;

  const oldVal = oldValue.trim();
  const newVal = newValue.trim();

  try {
    switch (normField) {
      case "category":
      case "productcategory":
      case "materialcategory":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, category: { equals: oldVal, mode: "insensitive" } },
            data: { category: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, category: { equals: oldVal, mode: "insensitive" } },
            data: { category: newVal },
          }),
        ]);
        break;
      case "subcategory":
      case "productsubcategory":
      case "materialsubcategory":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, subCategory: { equals: oldVal, mode: "insensitive" } },
            data: { subCategory: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, subCategory: { equals: oldVal, mode: "insensitive" } },
            data: { subCategory: newVal },
          }),
        ]);
        break;
      case "brand":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, brand: { equals: oldVal, mode: "insensitive" } },
            data: { brand: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, brand: { equals: oldVal, mode: "insensitive" } },
            data: { brand: newVal },
          }),
        ]);
        break;
      case "unit":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, unit: { equals: oldVal, mode: "insensitive" } },
            data: { unit: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, unit: { equals: oldVal, mode: "insensitive" } },
            data: { unit: newVal },
          }),
        ]);
        break;
      case "gender": {
        const prodsWithGender = await prisma.product.findMany({
          where: { userId, gender: { contains: oldVal, mode: "insensitive" } },
          select: { id: true, gender: true },
        }).catch(() => []);
        for (const p of prodsWithGender) {
          if (p.gender) {
            const updatedGender = p.gender
              .split(",")
              .map((g) => (g.trim().toLowerCase() === oldVal.toLowerCase() ? newVal : g.trim()))
              .filter(Boolean)
              .join(", ");
            await prisma.product.update({ where: { id: p.id }, data: { gender: updatedGender } }).catch(() => {});
          }
        }
        await Promise.all([
          prisma.productVariantAttribute.updateMany({
            where: {
              productVariant: { product: { userId } },
              productAttribute: { attributeName: { in: ["Gender", "gender"] } },
              attributeValue: { equals: oldVal, mode: "insensitive" },
            },
            data: { attributeValue: newVal },
          }).catch(() => {}),
          prisma.user.updateMany({
            where: {
              gender: { equals: oldVal, mode: "insensitive" },
              OR: [
                { id: userId },
                { userMapping: { superAdminId: userId } },
                { userMapping: { adminId: userId } },
              ],
            },
            data: { gender: newVal },
          }).catch(() => {}),
        ]);
        break;
      }
      case "referenceparty":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, referenceParty: { equals: oldVal, mode: "insensitive" } },
            data: { referenceParty: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, referenceParty: { equals: oldVal, mode: "insensitive" } },
            data: { referenceParty: newVal },
          }),
        ]);
        break;
      case "rackaddress":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, rackAddress: { equals: oldVal, mode: "insensitive" } },
            data: { rackAddress: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, rackAddress: { equals: oldVal, mode: "insensitive" } },
            data: { rackAddress: newVal },
          }),
          prisma.productVariant.updateMany({
            where: { product: { userId }, rackAddress: { equals: oldVal, mode: "insensitive" } },
            data: { rackAddress: newVal },
          }),
          prisma.materialVariant.updateMany({
            where: { material: { userId }, rackAddress: { equals: oldVal, mode: "insensitive" } },
            data: { rackAddress: newVal },
          }),
        ]);
        break;
      case "availability":
        await Promise.all([
          prisma.product.updateMany({
            where: { userId, availability: { equals: oldVal, mode: "insensitive" } },
            data: { availability: newVal },
          }),
          prisma.material.updateMany({
            where: { userId, availability: { equals: oldVal, mode: "insensitive" } },
            data: { availability: newVal },
          }),
        ]);
        break;
      case "manufacturinggroup":
        await prisma.material.updateMany({
          where: { userId, manufacturingGroup: { equals: oldVal, mode: "insensitive" } },
          data: { manufacturingGroup: newVal },
        });
        break;
      case "costapplyingmode":
        await prisma.material.updateMany({
          where: { userId, costApplyingMode: { equals: oldVal, mode: "insensitive" } },
          data: { costApplyingMode: newVal },
        });
        break;
      case "purchasetype":
        await prisma.material.updateMany({
          where: { userId, purchaseType: { equals: oldVal, mode: "insensitive" } },
          data: { purchaseType: newVal },
        });
        break;
      case "issuemode":
        await prisma.material.updateMany({
          where: { userId, issueMode: { equals: oldVal, mode: "insensitive" } },
          data: { issueMode: newVal },
        });
        break;
      case "consumptionmode":
        await prisma.material.updateMany({
          where: { userId, consumptionMode: { equals: oldVal, mode: "insensitive" } },
          data: { consumptionMode: newVal },
        });
        break;
      case "foruse":
        await prisma.material.updateMany({
          where: { userId, forUse: { equals: oldVal, mode: "insensitive" } },
          data: { forUse: newVal },
        });
        break;
      case "ledgergroup":
        await prisma.material.updateMany({
          where: { userId, ledgerGroup: { equals: oldVal, mode: "insensitive" } },
          data: { ledgerGroup: newVal },
        });
        break;
      case "color": {
        const [productsWithColor, materialsWithColor] = await Promise.all([
          prisma.product.findMany({
            where: { userId, colors: { isEmpty: false } },
            select: { id: true, colors: true },
          }).catch(() => []),
          prisma.material.findMany({
            where: { userId, colors: { isEmpty: false } },
            select: { id: true, colors: true },
          }).catch(() => []),
        ]);
        for (const p of productsWithColor) {
          if (p.colors.some((c) => c.trim().toLowerCase() === oldVal.toLowerCase())) {
            const updated = p.colors.map((c) => (c.trim().toLowerCase() === oldVal.toLowerCase() ? newVal : c));
            await prisma.product.update({ where: { id: p.id }, data: { colors: updated } });
          }
        }
        for (const m of materialsWithColor) {
          if (m.colors.some((c) => c.trim().toLowerCase() === oldVal.toLowerCase())) {
            const updated = m.colors.map((c) => (c.trim().toLowerCase() === oldVal.toLowerCase() ? newVal : c));
            await prisma.material.update({ where: { id: m.id }, data: { colors: updated } });
          }
        }
        await Promise.all([
          prisma.productVariantAttribute.updateMany({
            where: {
              productVariant: { product: { userId } },
              productAttribute: { attributeName: { in: ["Colour", "colour", "Color", "color"] } },
              attributeValue: { equals: oldVal, mode: "insensitive" },
            },
            data: { attributeValue: newVal },
          }).catch(() => {}),
          prisma.materialVariantAttribute.updateMany({
            where: {
              materialVariant: { material: { userId } },
              materialAttribute: { attributeName: { in: ["Colour", "colour", "Color", "color"] } },
              attributeValue: { equals: oldVal, mode: "insensitive" },
            },
            data: { attributeValue: newVal },
          }).catch(() => {}),
        ]);
        break;
      }
      case "size": {
        const productsWithSize = await prisma.product.findMany({
          where: { userId, sizeList: { contains: oldVal, mode: "insensitive" } },
          select: { id: true, sizeList: true },
        }).catch(() => []);
        for (const p of productsWithSize) {
          if (p.sizeList) {
            const sizes = p.sizeList.split(",").map((s) => s.trim());
            const updated = sizes.map((s) => (s.toLowerCase() === oldVal.toLowerCase() ? newVal : s));
            await prisma.product.update({ where: { id: p.id }, data: { sizeList: updated.join(", ") } });
          }
        }
        await Promise.all([
          prisma.productVariantAttribute.updateMany({
            where: {
              productVariant: { product: { userId } },
              productAttribute: { attributeName: { in: ["Size", "size", "Sizes", "sizes"] } },
              attributeValue: { equals: oldVal, mode: "insensitive" },
            },
            data: { attributeValue: newVal },
          }).catch(() => {}),
          prisma.materialVariantAttribute.updateMany({
            where: {
              materialVariant: { material: { userId } },
              materialAttribute: { attributeName: { in: ["Size", "size", "Sizes", "sizes"] } },
              attributeValue: { equals: oldVal, mode: "insensitive" },
            },
            data: { attributeValue: newVal },
          }).catch(() => {}),
        ]);
        break;
      }
      case "gstrate": {
        const oldGst = parseFloat(oldVal.replace("%", ""));
        const newGst = parseFloat(newVal.replace("%", ""));
        if (!isNaN(oldGst) && !isNaN(newGst)) {
          await Promise.all([
            prisma.product.updateMany({
              where: { userId, gstRate: oldGst },
              data: { gstRate: newGst },
            }),
            prisma.material.updateMany({
              where: { userId, gstRate: oldGst },
              data: { gstRate: newGst },
            }),
          ]);
        }
        break;
      }
      case "marketplace": {
        const prods = await prisma.product.findMany({
          where: { userId, marketplace: { contains: oldVal, mode: "insensitive" } },
          select: { id: true, marketplace: true },
        }).catch(() => []);
        for (const p of prods) {
          if (p.marketplace) {
            const updated = p.marketplace
              .split(",")
              .map((m) => (m.trim().toLowerCase() === oldVal.toLowerCase() ? newVal : m.trim()))
              .filter(Boolean)
              .join(", ");
            await prisma.product.update({ where: { id: p.id }, data: { marketplace: updated } });
          }
        }
        break;
      }
      case "company": {
        await Promise.all([
          prisma.company.updateMany({
            where: { userId, companyName: { equals: oldVal, mode: "insensitive" } },
            data: { companyName: newVal },
          }).catch(() => {}),
          prisma.employee.updateMany({
            where: { userId, company: { equals: oldVal, mode: "insensitive" } },
            data: { company: newVal },
          }).catch(() => {}),
        ]);

        const usersWithComp = await prisma.user.findMany({
          where: {
            OR: [
              { id: userId },
              { userMapping: { superAdminId: userId } },
              { userMapping: { adminId: userId } },
            ],
          },
          select: { id: true, company: true, companies: true },
        });
        for (const u of usersWithComp) {
          const hasArr = (u.companies || []).some((c) => c.trim().toLowerCase() === oldVal.toLowerCase());
          const hasStr = u.company && u.company.trim().toLowerCase() === oldVal.toLowerCase();
          if (hasArr || hasStr) {
            await prisma.user.update({
              where: { id: u.id },
              data: {
                ...(hasArr ? { companies: u.companies.map((c) => (c.trim().toLowerCase() === oldVal.toLowerCase() ? newVal : c)) } : {}),
                ...(hasStr ? { company: newVal } : {}),
              },
            }).catch(() => {});
          }
        }
        break;
      }
      case "department": {
        await prisma.employee.updateMany({
          where: { userId, department: { equals: oldVal, mode: "insensitive" } },
          data: { department: newVal },
        }).catch(() => {});

        const usersWithDept = await prisma.user.findMany({
          where: {
            OR: [
              { id: userId },
              { userMapping: { superAdminId: userId } },
              { userMapping: { adminId: userId } },
            ],
          },
          select: { id: true, department: true, departments: true },
        });
        for (const u of usersWithDept) {
          const hasArr = (u.departments || []).some((d) => d.trim().toLowerCase() === oldVal.toLowerCase());
          const hasStr = u.department && u.department.trim().toLowerCase() === oldVal.toLowerCase();
          if (hasArr || hasStr) {
            await prisma.user.update({
              where: { id: u.id },
              data: {
                ...(hasArr ? { departments: u.departments.map((d) => (d.trim().toLowerCase() === oldVal.toLowerCase() ? newVal : d)) } : {}),
                ...(hasStr ? { department: newVal } : {}),
              },
            }).catch(() => {});
          }
        }
        break;
      }
      case "businesstype":
        await prisma.company.updateMany({
          where: { userId, businessType: { equals: oldVal, mode: "insensitive" } },
          data: { businessType: newVal },
        }).catch(() => {});
        break;
      case "tradecategory":
        await prisma.company.updateMany({
          where: { userId, tradeCategory: { equals: oldVal, mode: "insensitive" } },
          data: { tradeCategory: newVal },
        }).catch(() => {});
        break;
      case "accounttype":
        await Promise.all([
          prisma.company.updateMany({
            where: { userId, accountType: { equals: oldVal, mode: "insensitive" } },
            data: { accountType: newVal },
          }).catch(() => {}),
          prisma.employee.updateMany({
            where: { userId, accountType: { equals: oldVal, mode: "insensitive" } },
            data: { accountType: newVal },
          }).catch(() => {}),
        ]);
        break;
      case "considerinpnl":
        await prisma.company.updateMany({
          where: { userId, considerInPnL: { equals: oldVal, mode: "insensitive" } },
          data: { considerInPnL: newVal },
        }).catch(() => {});
        break;
      case "designation":
      case "employeedesignation":
        await prisma.employee.updateMany({
          where: { userId, designation: { equals: oldVal, mode: "insensitive" } },
          data: { designation: newVal },
        }).catch(() => {});
        break;
      case "salarytype":
        await prisma.employee.updateMany({
          where: { userId, salaryType: { equals: oldVal, mode: "insensitive" } },
          data: { salaryType: newVal },
        }).catch(() => {});
        break;
      case "workerprocess":
        await prisma.employee.updateMany({
          where: { userId, workerProcess: { equals: oldVal, mode: "insensitive" } },
          data: { workerProcess: newVal },
        }).catch(() => {});
        break;
      case "branch":
        await prisma.employee.updateMany({
          where: { userId, branch: { equals: oldVal, mode: "insensitive" } },
          data: { branch: newVal },
        }).catch(() => {});
        break;
      case "bloodgroup":
        await prisma.employee.updateMany({
          where: { userId, bloodGroup: { equals: oldVal, mode: "insensitive" } },
          data: { bloodGroup: newVal },
        }).catch(() => {});
        break;
      case "accounthead":
        await prisma.party.updateMany({
          where: { userId, accountHead: { equals: oldVal, mode: "insensitive" } },
          data: { accountHead: newVal },
        }).catch(() => {});
        break;
      case "challanfor":
        await Promise.all([
          prisma.salesChallan.updateMany({
            where: { userId, challanFor: { equals: oldVal, mode: "insensitive" } },
            data: { challanFor: newVal },
          }).catch(() => {}),
          prisma.purchaseChallan.updateMany({
            where: { userId, challanFor: { equals: oldVal, mode: "insensitive" } },
            data: { challanFor: newVal },
          }).catch(() => {}),
        ]);
        break;
      case "stockoutfrom":
        await prisma.salesChallan.updateMany({
          where: { userId, stockOutFrom: { equals: oldVal, mode: "insensitive" } },
          data: { stockOutFrom: newVal },
        }).catch(() => {});
        break;
      case "stockin":
        await prisma.purchaseChallan.updateMany({
          where: { userId, stockIn: { equals: oldVal, mode: "insensitive" } },
          data: { stockIn: newVal },
        }).catch(() => {});
        break;
    }
  } catch (err) {
    console.error(`cascadeUpdateRecords error for ${normField}:`, err);
  }
};

/**
 * Updates an option's value, label or active state
 */
export const updateOptionService = async (userId, id, { field, value, label, isActive, oldValue, oldLabel }) => {
  await checkSettingMastersEditable(userId);
  const normField = normalizeFieldKey(field);
  const cleanField = normField;
  const cleanValue = value ? value.trim() : "";
  const cleanLabel = label ? label.trim() : cleanValue;
  const cleanOldValue = oldValue ? oldValue.trim() : "";
  const cleanOldLabel = oldLabel ? oldLabel.trim() : "";
  const aliases = getFieldAliases(cleanField);

  await ensureFieldDefaultsInDb(userId, cleanField);

  // Resolve real DB record even if legacy default_ prefix was passed
  let existing = null;
  if (id && !String(id).startsWith("default_")) {
    existing = await prisma.dropdownOption.findUnique({ where: { id } }).catch(() => null);
  }
  if (!existing && (cleanOldValue || cleanValue)) {
    const lookupVal = cleanOldValue || cleanValue;
    existing = await prisma.dropdownOption.findFirst({
      where: {
        userId,
        field: { in: aliases, mode: "insensitive" },
        value: { equals: lookupVal, mode: "insensitive" },
      },
    }).catch(() => null);
  }

  const effectiveOldValue = cleanOldValue || existing?.value || "";

  // 1. Cascade update to existing records if value or label changed
  if (normField === "color") {
    for (const [from, to] of colorRename(
      effectiveOldValue, cleanOldLabel || existing?.label, cleanValue, cleanLabel
    )) {
      await cascadeUpdateRecords(userId, normField, from, to);
    }
  } else if (effectiveOldValue && cleanValue && effectiveOldValue !== cleanValue) {
    await cascadeUpdateRecords(userId, normField, effectiveOldValue, cleanValue);
  } else if (cleanOldLabel && cleanLabel && cleanOldLabel !== cleanLabel) {
    await cascadeUpdateRecords(userId, normField, cleanOldLabel, cleanLabel);
  }

  // 2. Clear deleted marker for new value if user is explicitly updating/activating it
  if (cleanValue) {
    try {
      const cfgData = await getConfigDataObj(userId);
      const deletedArr = cfgData.deletedDefaultOptions?.[normField];
      if (Array.isArray(deletedArr)) {
        const lowerNew = cleanValue.toLowerCase();
        const filtered = deletedArr.filter((x) => String(x).toLowerCase() !== lowerNew);
        if (filtered.length !== deletedArr.length) {
          await saveConfigDataObj(userId, {
            ...cfgData,
            deletedDefaultOptions: { ...cfgData.deletedDefaultOptions, [normField]: filtered },
          });
        }
      }
    } catch {}
  }

  let updated;
  if (existing) {
    // Merge case-insensitively if target value already exists on another row to avoid duplicates or P2002
    if (cleanValue && existing.value.toLowerCase() !== cleanValue.toLowerCase()) {
      const collision = await prisma.dropdownOption.findFirst({
        where: {
          userId,
          id: { not: existing.id },
          field: { in: aliases, mode: "insensitive" },
          value: { equals: cleanValue, mode: "insensitive" },
        },
      }).catch(() => null);

      if (collision) {
        await prisma.dropdownOption.delete({ where: { id: existing.id } }).catch(() => {});
        updated = await prisma.dropdownOption.update({
          where: { id: collision.id },
          data: {
            field: cleanField,
            value: cleanValue,
            label: cleanLabel || collision.label,
            isActive: isActive !== undefined ? Boolean(isActive) : true,
          },
        });
      }
    }

    if (!updated) {
      updated = await prisma.dropdownOption.update({
        where: { id: existing.id },
        data: {
          field: cleanField,
          ...(cleanValue ? { value: cleanValue } : {}),
          ...(cleanLabel ? { label: cleanLabel } : {}),
          ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
        },
      });
    }
  } else {
    updated = await upsertUniqueDropdownOption(userId, {
      field: cleanField,
      value: cleanValue || effectiveOldValue,
      label: cleanLabel,
      respectDeleted: false,
      emitSync: false,
    });
  }

  if (normField === "rackaddress" || normField === "rack") {
    const finalVal = cleanValue || updated?.value || effectiveOldValue;
    if (updated?.isActive === false) {
      await deleteRackStructureFromSettingMaster(userId, [
        effectiveOldValue,
        finalVal,
      ]).catch(() => {});
    } else if (
      effectiveOldValue &&
      finalVal &&
      effectiveOldValue.trim().toLowerCase() !== finalVal.trim().toLowerCase()
    ) {
      await renameRackStructureFromSettingMaster(
        userId,
        effectiveOldValue,
        finalVal
      ).catch(() => {});
    } else if (finalVal) {
      await upsertRackStructureFromSettingMaster(userId, finalVal).catch(() => {});
    }
  }

  emitSettingMastersSync(userId, {
    action: isActive !== undefined && !cleanValue ? "toggle" : "update",
    field: normField,
    oldValue: effectiveOldValue,
    newValue: cleanValue || updated?.value,
    oldLabel: cleanOldLabel,
    newLabel: cleanLabel || updated?.label,
    isActive: updated?.isActive,
  });

  return updated;
};

/**
 * Quick toggle for isActive
 */
export const toggleOptionActiveService = async (userId, id, { field, value, isActive }) => {
  return await updateOptionService(userId, id, { field, value, isActive });
};

/**
 * Deletes an option cleanly from Setting Masters without modifying existing product/entity records.
 * Records deleted defaults in deletedDefaultOptions so they never respawn unless explicitly re-added.
 */
export const deleteOptionService = async (userId, id, { field, value, label }) => {
  await checkSettingMastersEditable(userId);
  const normField = normalizeFieldKey(field);
  const cleanValue = value ? String(value).trim() : "";
  const cleanLabel = label ? String(label).trim() : "";
  const aliases = getFieldAliases(normField);

  await ensureFieldDefaultsInDb(userId, normField);
  if (normField === "rackaddress" || normField === "rack") {
    await syncSettingMasterRacks(userId).catch(() => {});
  }

  let targetValue = cleanValue;
  let targetLabel = cleanLabel;
  if (id && !String(id).startsWith("default_")) {
    const existing = await prisma.dropdownOption.findUnique({ where: { id } }).catch(() => null);
    if (existing) {
      targetValue = existing.value;
      targetLabel = targetLabel || existing.label || existing.value;
    }
  }

  if (!targetValue && !id) {
    throw new Error("Value or ID is required to delete option");
  }

  if (id && !String(id).startsWith("default_")) {
    await prisma.dropdownOption.delete({ where: { id } }).catch(() => null);
  }

  const deleteConditions = [];
  if (targetValue) {
    deleteConditions.push({ value: { equals: targetValue, mode: "insensitive" } });
    deleteConditions.push({ label: { equals: targetValue, mode: "insensitive" } });
  }
  if (targetLabel && targetLabel !== targetValue) {
    deleteConditions.push({ value: { equals: targetLabel, mode: "insensitive" } });
    deleteConditions.push({ label: { equals: targetLabel, mode: "insensitive" } });
  }

  const deleted = deleteConditions.length > 0
    ? await prisma.dropdownOption.deleteMany({
        where: {
          userId,
          field: { in: aliases, mode: "insensitive" },
          OR: deleteConditions,
        },
      }).catch(() => null)
    : null;

  // Record deleted values in deletedDefaultOptions so defaults & old entity distinct lists stay hidden
  try {
    const cfgData = await getConfigDataObj(userId);
    const deletedMap = {
      ...(cfgData.deletedDefaultOptions && typeof cfgData.deletedDefaultOptions === "object"
        ? cfgData.deletedDefaultOptions
        : {}),
    };
    const deletedSet = new Set(
      (deletedMap[normField] || []).map((v) => String(v).toLowerCase())
    );
    if (targetValue) deletedSet.add(targetValue.toLowerCase());
    if (targetLabel && targetLabel !== "__DELETED__") deletedSet.add(targetLabel.toLowerCase());
    deletedMap[normField] = Array.from(deletedSet);

    await saveConfigDataObj(userId, {
      ...cfgData,
      deletedDefaultOptions: deletedMap,
    });
  } catch {}

  if (normField === "rackaddress" || normField === "rack") {
    await deleteRackStructureFromSettingMaster(userId, [
      targetValue,
      targetLabel,
    ]).catch(() => {});
  }

  emitSettingMastersSync(userId, {
    action: "delete",
    field: normField,
    value: targetValue,
    label: targetLabel,
  });

  return { success: true, count: deleted?.count || 1 };
};

/**
 * Returns all Setting Master dropdown options from DB (seeding any new un-deleted defaults first),
 * strictly deduplicated case-insensitively per normalized field.
 */
export const getAllMasterDropdownOptionsService = async (userId) => {
  await seedAllSettingMasterDefaultsService(userId).catch(() => {});

  let dbOptions = [];
  try {
    dbOptions = await prisma.dropdownOption.findMany({
      where: {
        userId,
        NOT: { field: { in: Array.from(EXCLUDED_FIELDS) } },
      },
      orderBy: { createdAt: "asc" },
    });
  } catch (err) {
    console.error("Error fetching master dropdown options:", err.message);
  }

  const seenPerField = new Map();
  const merged = [];

  (dbOptions || []).forEach((opt) => {
    if (opt.label === "__DELETED__") return;
    const norm = normalizeFieldKey(opt.field);
    if (!norm || EXCLUDED_FIELDS.has(norm)) return;

    const valLower = String(opt.value || "").trim().toLowerCase();
    if (!valLower) return;
    if (norm === "category" && RETIRED_DEFAULT_PRODUCT_CATEGORIES.has(valLower)) return;

    if (!seenPerField.has(norm)) seenPerField.set(norm, new Set());
    if (seenPerField.get(norm).has(valLower)) return;
    seenPerField.get(norm).add(valLower);

    const builtin = BUILTIN_OTHER_DROPDOWNS[norm];
    const defaults = builtin?.defaults || [];

    merged.push({
      id: opt.id,
      field: norm,
      value: opt.value,
      label: opt.label || opt.value,
      isActive: opt.isActive !== false,
      isDefault: defaults.some(
        (d) => d.toLowerCase() === valLower || d.toLowerCase() === String(opt.label || "").trim().toLowerCase()
      ),
    });
  });

  return merged;
};
