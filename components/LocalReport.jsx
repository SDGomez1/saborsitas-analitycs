"use client";

import { createContext, useContext } from "react";
import Dashboard from "./Dashboard.jsx";

const LocalReportContext = createContext(null);

export function LocalReportProvider({ data, children }) {
  return (
    <LocalReportContext.Provider value={data}>
      {children}
    </LocalReportContext.Provider>
  );
}

export default function LocalReport({ view }) {
  const data = useContext(LocalReportContext);
  if (!data) throw new Error("Local report data is unavailable");
  return <Dashboard data={data} initialView={view} />;
}
