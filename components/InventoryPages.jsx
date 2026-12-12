"use client";

import { useBusiness, useForecastState } from "./BusinessContext.jsx";
import InventoryStock from "./InventoryStock.jsx";
import InventoryBaselines from "./InventoryBaselines.jsx";
import InventoryComparison from "./InventoryComparison.jsx";
import InventoryCash from "./InventoryCash.jsx";
import InventoryForecast from "./InventoryForecast.jsx";
import InventoryOrders from "./InventoryOrders.jsx";
import InventoryDashboard from "./InventoryDashboard.jsx";

export function StockScreen() {
  const { business } = useBusiness();
  return <InventoryStock businessId={business._id} />;
}

export function BaselinesScreen() {
  const { business } = useBusiness();
  const { setRequest, setCopyState } = useForecastState();
  return (
    <InventoryBaselines
      businessId={business._id}
      onSaved={() => {
        setRequest({});
        setCopyState({});
      }}
    />
  );
}

export function ComparisonScreen() {
  const { business } = useBusiness();
  return <InventoryComparison businessId={business._id} />;
}

export function CashScreen() {
  const { business } = useBusiness();
  return <InventoryCash key={business._id} businessId={business._id} />;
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
