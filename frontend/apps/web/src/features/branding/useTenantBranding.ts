import { useContext } from "react";
import { TenantBrandingContext } from "./TenantBrandingContext";

export const useTenantBranding = () => useContext(TenantBrandingContext);