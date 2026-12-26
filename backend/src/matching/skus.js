// Which SKU a Tally stock item is: its name or an alias is a SKU, else it
// carries a marketplace code ROMS maps to exactly one SKU ('... ITEM
// CODE-10192283'). One rule for the engine's checks and for Match review's
// line-by-line table (itemLines.js).
const { exactKey, normKey, compactKey } = require('./docno');

// (companyId, item name) => SKU or null. products: [{ sku_code }], vendorCodes:
// [{ vendor_item_code, sku_code }], stockItems: [{ company_id, name, aliases }].
function skuResolver({ products = [], vendorCodes = [], stockItems = [] }) {
  const skuExact = new Map(products.filter((p) => p.sku_code).map((p) => [exactKey(p.sku_code), p.sku_code]));
  const skuNorm = new Map(products.filter((p) => p.sku_code).map((p) => [normKey(p.sku_code), p.sku_code]));
  const skuByCode = new Map();
  for (const vc of vendorCodes) {
    const k = compactKey(vc.vendor_item_code);
    if (k.length < 4 || !vc.sku_code) continue;
    skuByCode.set(k, skuByCode.has(k) && skuByCode.get(k) !== vc.sku_code ? null : vc.sku_code);
  }
  const skuInName = (name) => {
    const found = new Set(exactKey(name).split(/[^A-Z0-9]+/).map((t) => skuByCode.get(t)).filter(Boolean));
    return found.size === 1 ? [...found][0] : null;
  };
  const itemSku = new Map();
  for (const it of stockItems) {
    const names = [it.name, ...(it.aliases || [])];
    const sku = names.map((n) => skuExact.get(exactKey(n))).find(Boolean)
      || names.map((n) => skuNorm.get(normKey(n))).find(Boolean)
      || names.map(skuInName).find(Boolean)
      || null;
    if (sku) itemSku.set(`${it.company_id}|${exactKey(it.name)}`, sku);
  }
  return (companyId, item) => itemSku.get(`${companyId}|${exactKey(item)}`) || null;
}

module.exports = { skuResolver };
