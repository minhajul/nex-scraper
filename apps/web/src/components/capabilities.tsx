"use client";
import type { Capabilities } from "@nex/shared";
import { createContext, useContext } from "react";
import { NO_CAPABILITIES } from "@/lib/client";

const CapabilitiesContext = createContext<Capabilities>(NO_CAPABILITIES);

export const CapabilitiesProvider = CapabilitiesContext.Provider;

export const useCapabilities = () => useContext(CapabilitiesContext);
