"use client";
import { createContext, useContext } from "react";
import type { Capabilities } from "@nex/shared";
import { NO_CAPABILITIES } from "@/lib/client";

const CapabilitiesContext = createContext<Capabilities>(NO_CAPABILITIES);

export const CapabilitiesProvider = CapabilitiesContext.Provider;

export const useCapabilities = () => useContext(CapabilitiesContext);
