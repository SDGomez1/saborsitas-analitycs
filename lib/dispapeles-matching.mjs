export const isCategoryBProduct = product => /^B/i.test(product.code);

function beverageName(name) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
    .replace(/\(\d+\)(?:KZ)?/g, ' ')
    .replace(/COCA-COLA/g, 'COCA COLA')
    .replace(/SCHWEPPES GINGER/g, 'GINGER ALE')
    .replace(/FUZE MANGO M\b/g, 'FUZE MANGO')
    .replace(/FUZE MANZANA L\b/g, 'FUZE MANZANA')
    .replace(/\bPET\s+(\d+)\b(?!\s*ML)/g, '$1ML PET')
    .replace(/(\d+)\s*ML\b/g, '$1ML')
    .replace(/\b(?:PET|NR)\b/g, ' ')
    .replace(/AGUA BRISA GAS\b/g, 'AGUA BRISA CON GAS')
    .replace(/\s+/g, ' ').trim()
    .replace(/^AGUA BRISA 600ML SIN GAS$/, 'AGUA BRISA 600ML');
}

export function matchDispapelesProduct(item, catalog) {
  const matches = [...new Map(catalog.filter(product => isCategoryBProduct(product) && beverageName(product.name) === beverageName(item.name)).map(product => [product.code, product])).values()];
  return matches.length === 1 ? matches[0] : null;
}
