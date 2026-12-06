export function buildProductInsights(data) {
  const invoiceCount = data.invoiceCount ?? data.count ?? 0;
  const products = (data.products ?? []).map((product) => ({
    ...product,
    code: product.code ?? product.key,
    name: product.name ?? product.label,
    invoiceShare: invoiceCount > 0 ? product.invoiceCount / invoiceCount : null,
  }));
  const popularProducts = products
    .filter((product) => product.invoiceCount > 0)
    .sort(
      (a, b) => b.invoiceCount - a.invoiceCount || a.code.localeCompare(b.code),
    );
  const discountedProducts = products
    .filter((product) => BigInt(product.discount) > 0n)
    .sort((a, b) => {
      const difference = BigInt(b.discount) - BigInt(a.discount);
      return difference === 0n
        ? a.code.localeCompare(b.code)
        : difference > 0n
          ? 1
          : -1;
    });
  const positiveDiscount = discountedProducts.reduce(
    (total, product) => total + BigInt(product.discount),
    0n,
  );
  return {
    invoiceCount,
    popularProducts,
    discountedProducts: discountedProducts.map((product) => ({
      ...product,
      discountShare:
        Number((BigInt(product.discount) * 1000000n) / positiveDiscount) /
        1000000,
    })),
    positiveDiscount: positiveDiscount.toString(),
    hasNegativeDiscount: products.some(
      (product) => BigInt(product.discount) < 0n,
    ),
  };
}
