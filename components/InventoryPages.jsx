"use client";

import { useBusiness } from "./BusinessContext.jsx";
import InventoryStock from "./InventoryStock.jsx";
import InventoryComparison from "./InventoryComparison.jsx";
import InventoryForecast from "./InventoryForecast.jsx";
import InventoryOrders from "./InventoryOrders.jsx";
import InventoryDashboard from "./InventoryDashboard.jsx";

export function StockScreen() {
  const { business } = useBusiness();
  return <InventoryStock businessId={business._id} />;
}

export function ComparisonScreen() {
  const { business } = useBusiness();
  return <InventoryComparison businessId={business._id} />;
}

export function ForecastScreen() {
  const { business } = useBusiness();
  return <InventoryForecast businessId={business._id} />;
}

export function OrdersScreen() {
  const { business } = useBusiness();
  return <InventoryOrders businessId={business._id} />;
}

export function PurchaseMetricsScreen() {
  const { business } = useBusiness();
  return <InventoryDashboard businessId={business._id} />;
}
