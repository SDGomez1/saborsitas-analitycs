"use client";

import { createContext, useContext, useRef, useState } from "react";

const BusinessContext = createContext(null);
const ForecastContext = createContext(null);

export function BusinessProvider({ business, settings, children }) {
  const [days, setDays] = useState("");
  const [request, setRequest] = useState({});
  const [copyState, setCopyState] = useState({});
  const pending = useRef(false);
  return (
    <BusinessContext.Provider value={{ business, settings }}>
      <ForecastContext.Provider
        value={{
          days,
          setDays,
          request,
          setRequest,
          copyState,
          setCopyState,
          pending,
        }}
      >
        {children}
      </ForecastContext.Provider>
    </BusinessContext.Provider>
  );
}

export const useBusiness = () => useContext(BusinessContext);
export const useForecastState = () => useContext(ForecastContext);
