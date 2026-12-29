import {
  createContext,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "../../shared/session/useAuth";
import { authStorage } from "../../shared/session/authStorage";
import { resolveApiResourceUrl, tenantApi } from "../../shared/api/api";
import { getCachedRequest } from "../../shared/api/queryCache";
import type { TenantBranding } from "../../shared/contracts/index";

interface TenantBrandingContextValue {
  branding: TenantBranding;
  loading: boolean;
  refreshBranding: () => Promise<void>;
  setBranding: (branding: TenantBranding) => void;
}

const EMPTY_BRANDING: TenantBranding = {
  displayName: "",
  logoUrl: null,
  primaryColor: null,
  supportEmail: null,
  logoFileId: null,
};

export const TenantBrandingContext = createContext<TenantBrandingContextValue>({
  branding: EMPTY_BRANDING,
  loading: false,
  refreshBranding: async () => undefined,
  setBranding: () => undefined,
});

export function TenantBrandingProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, tenant } = useAuth();
  const viewer = isAuthenticated ? authStorage.viewerKey() : null;
  const [ownedBranding, setOwnedBranding] = useState<{ viewer: string | null; value: TenantBranding }>({ viewer: null, value: EMPTY_BRANDING });
  const branding = ownedBranding.viewer === viewer ? ownedBranding.value : EMPTY_BRANDING;
  const setBranding = useCallback((value: TenantBranding) => {
    if (!viewer || authStorage.viewerKey() !== viewer) return;
    setOwnedBranding({ viewer, value: { ...value, logoUrl: resolveApiResourceUrl(value.logoUrl) } });
  }, [viewer]);
  const [loading, setLoading] = useState(false);

  const tenantName = tenant?.name;
  const tenantIdentifier = tenant?.identifier;
  const refreshBranding = useCallback(async (force = true) => {
    if (!isAuthenticated || !tenantIdentifier || !viewer) {
      setOwnedBranding({ viewer: null, value: EMPTY_BRANDING });
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const response = await getCachedRequest<TenantBranding>(tenantApi, "/tenant/branding", 30_000, force);
      setBranding(response);
    } catch {
      // Tenant registry data remains a safe fallback if branding was not configured yet.
      if (authStorage.viewerKey() === viewer) {
        setOwnedBranding(current => ({ viewer, value: current.viewer === viewer
          ? { ...current.value, displayName: current.value.displayName || tenantName || "" }
          : { ...EMPTY_BRANDING, displayName: tenantName || "" } }));
      }
    } finally {
      if (authStorage.viewerKey() === viewer) setLoading(false);
    }
  }, [isAuthenticated, setBranding, tenantIdentifier, tenantName, viewer]);

  useEffect(() => {
    void refreshBranding(false);
  }, [refreshBranding]);

  useEffect(() => {
    if (!branding.primaryColor) return;

    const previous = document.documentElement.style.getPropertyValue("--tenant-primary");
    document.documentElement.style.setProperty("--tenant-primary", branding.primaryColor);
    return () => {
      if (previous) document.documentElement.style.setProperty("--tenant-primary", previous);
      else document.documentElement.style.removeProperty("--tenant-primary");
    };
  }, [branding.primaryColor]);

  const value = useMemo<TenantBrandingContextValue>(() => ({
    branding,
    loading,
    refreshBranding,
    setBranding,
  }), [branding, loading, refreshBranding]);

  return (
    <TenantBrandingContext.Provider value={value}>
      {children}
    </TenantBrandingContext.Provider>
  );
}
