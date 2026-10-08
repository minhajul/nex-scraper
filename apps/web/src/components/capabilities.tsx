"use client";
import { createContext, useContext } from "react";
import { Capabilities, NO_CAPABILITIES } from "@/lib/client";

const CapabilitiesContext = createContext<Capabilities>(NO_CAPABILITIES);

export const CapabilitiesProvider = CapabilitiesContext.Provider;

export const useCapabilities = () => useContext(CapabilitiesContext);
