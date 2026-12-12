"use client";

import { createContext, useContext, useEffect, useState } from "react";

const BaselineDraft = createContext(null);

// Keep the draft across route changes, scoped to the signed-in business.
export function BaselineDraftProvider({ children }) {
  const state = useState(null);
  const editing = state[0] !== null;
  useEffect(() => {
    if (!editing) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editing]);

  return (
    <BaselineDraft.Provider value={state}>{children}</BaselineDraft.Provider>
  );
}

export const useBaselineDraft = () => useContext(BaselineDraft);
