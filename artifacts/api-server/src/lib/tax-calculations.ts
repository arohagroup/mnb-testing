import type { FinancePostingClient } from "./finance-posting";

export type TaxSettings = {
  vat: {
    vatRegistered: boolean;
    vatRate: number;
    vatInclusive: boolean;
    applyVatToDelivery: boolean;
    applyVatToServiceCharge: boolean;
  };
  service: {
    serviceChargeEnabled: boolean;
    serviceChargeRate: number;
    serviceChargeLabel?: string;
    applyToTakeaway: boolean;
    applyToDelivery: boolean;
  };
};

const roundMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const toMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000);
const fromMilli = (value: number) => value / 1000;

function parseSection(value: unknown) {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      throw new Error("Stored tax settings are not valid JSON");
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
}

function readRate(value: unknown, fallback: number) {
  const rate = Number(value);
  return Number.isFinite(rate) && rate >= 0 && rate <= 1000 ? rate : fallback;
}

export async function loadTaxSettings(client: Pick<FinancePostingClient, "query">): Promise<TaxSettings> {
  const { rows } = await client.query(`SELECT section, data FROM tax_settings WHERE section = ANY($1::text[])`, [["vat", "service"]]);
  const sections: Record<string, Record<string, any>> = {};
  for (const row of rows) sections[String(row.section)] = parseSection(row.data);
  if (!sections.vat || !sections.service) {
    throw new Error("VAT and service-charge settings must be configured before recording a transaction");
  }

  const vat = sections.vat;
  const service = sections.service;
  const vatRate = Number(vat.vatRate);
  const serviceRate = Number(service.serviceChargeRate);
  if (vat.vatRegistered === true && (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 1000)) {
    throw new Error("A valid VAT rate is required while VAT registration is enabled");
  }
  if (service.serviceChargeEnabled === true &&
      (!Number.isFinite(serviceRate) || serviceRate < 0 || serviceRate > 1000)) {
    throw new Error("A valid service-charge rate is required while service charge is enabled");
  }
  return {
    vat: {
      vatRegistered: vat.vatRegistered === true,
      vatRate: readRate(vat.vatRate, 0),
      vatInclusive: vat.vatInclusive === true,
      applyVatToDelivery: vat.applyVatToDelivery === true,
      applyVatToServiceCharge: vat.applyVatToServiceCharge === true,
    },
    service: {
      serviceChargeEnabled: service.serviceChargeEnabled === true,
      serviceChargeRate: readRate(service.serviceChargeRate, 0),
      serviceChargeLabel: typeof service.serviceChargeLabel === "string" ? service.serviceChargeLabel : undefined,
      applyToTakeaway: service.applyToTakeaway === true,
      applyToDelivery: service.applyToDelivery === true,
    },
  };
}

export function normalizeTaxCategory(value: unknown) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export function taxRateForTreatment(settings: TaxSettings, treatment: unknown) {
  if (treatment === "zero") return 0;
  if (treatment !== "standard") {
    throw new Error("Choose Standard Rated or Zero Rated for every menu item before checkout");
  }
  if (!settings.vat.vatRegistered) return 0;
  return settings.vat.vatRate;
}

export function getConfiguredInvoiceVatRate(settings: TaxSettings) {
  return settings.vat.vatRegistered ? settings.vat.vatRate : 0;
}

export type PosTaxInput = {
  items: Array<{ itemId: string; name: string; vatTreatment: "standard" | "zero"; category?: string; quantity: number; unitPrice: number; lineTotal?: number }>;
  discountPercent: number;
  orderType: string;
};

export function calculatePosTax(settings: TaxSettings, input: PosTaxInput) {
  if (!Array.isArray(input.items) || input.items.length === 0) throw new Error("At least one item is required");
  const discountPercent = Number(input.discountPercent);
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new Error("Discount percent must be between 0 and 100");
  }

  const items = input.items.map((item) => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    const computedMilli = toMilli(quantity * unitPrice);
    if (item.vatTreatment !== "standard" && item.vatTreatment !== "zero") {
      throw new Error("Choose Standard Rated or Zero Rated for every menu item before checkout");
    }
    if (!item.itemId || !item.name || !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(unitPrice) || unitPrice < 0 || computedMilli < 0 ||
        (item.lineTotal !== undefined && toMilli(Number(item.lineTotal)) !== computedMilli)) {
      throw new Error("POS cart contains an invalid item, tax rate choice, or line total");
    }
    const vatRate = taxRateForTreatment(settings, item.vatTreatment);
    return {
      itemId: item.itemId,
      name: item.name,
      vatTreatment: item.vatTreatment,
      vatRate,
      category: item.category ?? "",
      quantity,
      unitPrice: roundMilli(unitPrice),
      lineTotal: fromMilli(computedMilli),
    };
  });

  const subtotalMilli = items.reduce((sum, item) => sum + toMilli(item.lineTotal), 0);
  const discountMilli = Math.min(subtotalMilli, toMilli(fromMilli(subtotalMilli) * discountPercent / 100));
  let remainingDiscountMilli = discountMilli;
  const discountedItems = items.map((item, index) => {
    const lineMilli = toMilli(item.lineTotal);
    const allocatedDiscount = index === items.length - 1 || subtotalMilli === 0
      ? remainingDiscountMilli
      : Math.min(remainingDiscountMilli, Math.round(discountMilli * lineMilli / subtotalMilli));
    remainingDiscountMilli -= allocatedDiscount;
    return { ...item, discountedMilli: Math.max(0, lineMilli - allocatedDiscount) };
  });

  const orderType = normalizeTaxCategory(input.orderType);
  const serviceApplies = settings.service.serviceChargeEnabled &&
    (orderType === "dine_in" || orderType === "dinein" ||
      (orderType === "takeaway" && settings.service.applyToTakeaway) ||
      (orderType === "delivery" && settings.service.applyToDelivery));
  const baseAfterDiscountMilli = subtotalMilli - discountMilli;
  const itemVatMilli = discountedItems.reduce((sum, item) => {
    const deliveryVatApplies = orderType !== "delivery" || settings.vat.applyVatToDelivery;
    const rate = deliveryVatApplies ? taxRateForTreatment(settings, item.vatTreatment) : 0;
    const base = fromMilli(item.discountedMilli);
    const vat = settings.vat.vatInclusive
      ? base * rate / (100 + rate)
      : base * rate / 100;
    return sum + toMilli(vat);
  }, 0);
  const serviceChargeMilli = serviceApplies
    ? toMilli(fromMilli(baseAfterDiscountMilli) * settings.service.serviceChargeRate / 100)
    : 0;
  const serviceChargeVatMilli = settings.vat.vatRegistered && settings.vat.applyVatToServiceCharge
    ? toMilli(fromMilli(serviceChargeMilli) * settings.vat.vatRate / 100)
    : 0;
  const totalVatMilli = itemVatMilli + serviceChargeVatMilli;
  const totalMilli = baseAfterDiscountMilli +
    (settings.vat.vatInclusive ? 0 : itemVatMilli) +
    serviceChargeMilli + serviceChargeVatMilli;
  const netItemsMilli = baseAfterDiscountMilli - (settings.vat.vatInclusive ? itemVatMilli : 0);

  return {
    items,
    subtotal: fromMilli(subtotalMilli),
    discount: fromMilli(discountMilli),
    discountPercent,
    vat: fromMilli(totalVatMilli),
    itemVat: fromMilli(itemVatMilli),
    serviceCharge: fromMilli(serviceChargeMilli),
    serviceChargeVat: fromMilli(serviceChargeVatMilli),
    netItems: fromMilli(netItemsMilli),
    total: fromMilli(totalMilli),
    vatInclusive: settings.vat.vatInclusive,
    vatRegistered: settings.vat.vatRegistered,
    orderType: input.orderType,
    taxSnapshot: {
      vatRegistered: settings.vat.vatRegistered,
      vatRate: settings.vat.vatRate,
      vatInclusive: settings.vat.vatInclusive,
      menuItemVatTreatments: items.map(item => ({ itemId: item.itemId, vatTreatment: item.vatTreatment })),
      applyVatToServiceCharge: settings.vat.applyVatToServiceCharge,
      serviceChargeEnabled: settings.service.serviceChargeEnabled,
      serviceChargeRate: settings.service.serviceChargeRate,
      serviceChargeApplied: serviceApplies,
      orderType: input.orderType,
    },
  };
}