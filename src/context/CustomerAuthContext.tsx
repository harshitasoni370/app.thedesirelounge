import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  getCustomerProfile,
  loginWithGoogle as loginWithGoogleApi,
  logoutCustomer,
  normalizeCustomerProfile,
  sendCustomerOtp,
  verifyCustomerOtp,
  type CustomerAuthResult,
  type CustomerProfile,
  type CustomerProfileFallback,
} from "@/api/customerAuth.api";
import { useSession } from "@/context/SessionContext";
import { readLocal, writeLocal } from "@/utils/storage";
import {
  clearSharedCustomerSession,
  getNextSignInTimestamp,
  getSafeTimeoutDelay,
  isSessionRevoked,
  readSharedCustomerSession,
  writeSharedCustomerSession,
} from "@/utils/sharedCustomerSession";

interface StoredCustomerSession {
  token: string;
  profile?: CustomerProfile;
  expiresAt?: number;
  /** When the customer signed in; lets the newest sign-in/logout win across both sites. */
  signedInAt?: number;
}

interface CustomerAuthContextValue {
  customer: CustomerProfile | null;
  token: string;
  isLoading: boolean;
  requestOtp: (input: CustomerOtpInput) => Promise<void>;
  verifyOtp: (input: CustomerOtpInput & { otp: string }) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<void>;
  logout: () => Promise<void>;
}

export interface CustomerOtpInput extends CustomerProfileFallback {
  countryCode: string;
  mobile: string;
  isRegistration: boolean;
}

const CustomerAuthContext = createContext<CustomerAuthContextValue | undefined>(undefined);
export const STORAGE_KEY = "ff_customer_auth_v1";
const LAST_ORDER_STORAGE_KEY = "ff_last_order_v1";

function isStoredSession(value: unknown): value is StoredCustomerSession {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.token === "string" && Boolean(record.token);
}

function getGoogleProfileFallback(idToken: string): CustomerProfileFallback {
  const encodedPayload = idToken.split(".")[1];
  if (!encodedPayload) {
    console.warn("Google returned an ID token without a profile payload.");
    return {};
  }

  try {
    const base64 = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Google ID token profile payload is not an object.");
    }

    const claims = payload as Record<string, unknown>;
    const readClaim = (key: string) => {
      const value = claims[key];
      return typeof value === "string" ? value.trim() : "";
    };
    const name = readClaim("name");
    const nameParts = name.split(/\s+/).filter(Boolean);
    const firstName = readClaim("given_name") || nameParts[0] || "";
    const lastName = readClaim("family_name") || nameParts.slice(1).join(" ");

    return {
      firstName,
      lastName,
      name,
      email: readClaim("email"),
    };
  } catch (error) {
    console.warn("Could not read the Google profile from its ID token.", error);
    return {};
  }
}

function getErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object" || !("response" in error)) return undefined;
  const response = (error as { response?: { status?: unknown } }).response;
  return typeof response?.status === "number" ? response.status : undefined;
}

function getTokenExpiry(token: string): number {
  const payload = token.split(".")[1];
  if (!payload) return 0;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const expiry = Number(JSON.parse(decoded).exp);
    return Number.isFinite(expiry) && expiry > 0 ? expiry * 1000 : 0;
  } catch {
    return 0;
  }
}

function getErrorDetail(error: unknown): string {
  const parts: string[] = [];
  if (error instanceof Error) parts.push(error.message);
  if (error && typeof error === "object" && "response" in error) {
    const data = (error as { response?: { data?: unknown } }).response?.data;
    if (typeof data === "string") parts.push(data.slice(0, 300));
    else if (data && typeof data === "object") {
      try {
        parts.push(JSON.stringify(data).slice(0, 300));
      } catch {
        // Ignore data that cannot be serialised.
      }
    }
  }
  return parts.join(" ");
}

// Only a real "your sign-in is no longer valid" answer ends the session. A 403
// from a firewall/CORS/proxy, a timeout or a server error must NOT log the
// customer out of both sites.
function isExpiredAuthError(error: unknown): boolean {
  const status = getErrorStatus(error);
  const detail = getErrorDetail(error);
  const invalidSession =
    /(?:token|session|sign.?in|log.?in).{0,40}(?:expired|invalid|revoked|no longer valid)|(?:expired|invalid|revoked).{0,40}(?:token|session|sign.?in|log.?in)/i.test(
      detail,
    );
  if (status === 401 || status === 403) return invalidSession;
  return error instanceof Error && invalidSession;
}

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const { session, websiteConfig, websiteConfigStatus, clearTableSelection } = useSession();
  const companyId = session.companyId || websiteConfig?.companyId || "";
  const storageKey = `${STORAGE_KEY}:${companyId || "pending"}`;
  const [customer, setCustomer] = useState<CustomerProfile | null>(null);
  const [token, setToken] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const persistAuthenticatedSession = useCallback((
    authenticated: CustomerAuthResult,
    fallback: CustomerProfileFallback,
  ) => {
    const profile = normalizeCustomerProfile(authenticated.profile, fallback);
    const next: StoredCustomerSession = {
      token: authenticated.token,
      profile,
      expiresAt: getTokenExpiry(authenticated.token) || undefined,
      signedInAt: getNextSignInTimestamp(companyId),
    };
    writeLocal(storageKey, next);
    writeSharedCustomerSession(companyId, next);
    setToken(authenticated.token);
    setCustomer(profile);
  }, [companyId, storageKey]);

  useEffect(() => {
    if (!companyId) {
      setCustomer(null);
      setToken("");
      setIsLoading(websiteConfigStatus === "loading");
      return;
    }

    const shared = readSharedCustomerSession(companyId);
    const localStored = readLocal<StoredCustomerSession | null>(storageKey, null);
    if (shared?.loggedOut) {
      writeLocal(storageKey, null);
      setCustomer(null);
      setToken("");
      setIsLoading(false);
      return;
    }
    const stored = shared?.token ? shared : localStored;
    if (!isStoredSession(stored)) {
      setCustomer(null);
      setToken("");
      setIsLoading(false);
      return;
    }
    if (shared?.token) {
      writeLocal(storageKey, stored);
    } else {
      writeSharedCustomerSession(companyId, stored);
    }

    const expiresAt = Number(stored.expiresAt) || getTokenExpiry(stored.token);
    if (expiresAt && expiresAt <= Date.now()) {
      writeLocal(storageKey, null);
      clearSharedCustomerSession(companyId, stored.token);
      setCustomer(null);
      setToken("");
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setCustomer(stored.profile ? normalizeCustomerProfile(stored.profile) : null);
    setToken(stored.token);
    setIsLoading(true);

    getCustomerProfile(stored.token, controller.signal, stored.profile)
      .then((profile) => {
        if (controller.signal.aborted) return;
        const next: StoredCustomerSession = {
          ...stored,
          token: stored.token,
          profile,
          expiresAt: expiresAt || undefined,
        };
        if (isSessionRevoked(companyId, next)) {
          // The customer logged out on the other site while this request ran.
          writeLocal(storageKey, null);
          setCustomer(null);
          setToken("");
          return;
        }
        writeLocal(storageKey, next);
        writeSharedCustomerSession(companyId, next);
        setCustomer(profile);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isExpiredAuthError(error)) {
          writeLocal(storageKey, null);
          clearSharedCustomerSession(companyId, stored.token);
          setCustomer(null);
          setToken("");
          return;
        }
        console.error("Could not validate the saved customer session", error);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [companyId, storageKey, websiteConfigStatus]);

  useEffect(() => {
    const syncSession = (event: StorageEvent) => {
      if (event.key !== null && event.key !== storageKey) return;
      const shared = readSharedCustomerSession(companyId);
      if (shared?.loggedOut) {
        writeLocal(storageKey, null);
        setCustomer(null);
        setToken("");
        setIsLoading(false);
        return;
      }
      const localStored = readLocal<StoredCustomerSession | null>(storageKey, null);
      const stored = shared?.token ? shared : localStored;
      if (!shared?.token && isStoredSession(localStored)) {
        writeSharedCustomerSession(companyId, localStored);
      }
      const expiresAt = stored && (Number(stored.expiresAt) || getTokenExpiry(stored.token));
      if (!isStoredSession(stored) || (expiresAt && expiresAt <= Date.now())) {
        if (stored) writeLocal(storageKey, null);
        setCustomer(null);
        setToken("");
        setIsLoading(false);
        return;
      }
      setToken(stored.token);
      setCustomer(stored.profile ? normalizeCustomerProfile(stored.profile) : null);
      setIsLoading(false);
    };
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, [companyId, storageKey]);

  useEffect(() => {
    const syncSharedSession = () => {
      const shared = readSharedCustomerSession(companyId);
      if (!shared) return;
      if (shared.loggedOut) {
        if (token || customer) {
          writeLocal(storageKey, null);
          setCustomer(null);
          setToken("");
          setIsLoading(false);
        }
        return;
      }
      if (!shared.token) return;
      const stored = shared;
      if (stored.token === token && stored.profile?.customerId === customer?.customerId) return;
      writeLocal(storageKey, stored);
      setToken(stored.token);
      setCustomer(stored.profile ? normalizeCustomerProfile(stored.profile) : null);
      setIsLoading(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") syncSharedSession();
    };
    const interval = window.setInterval(syncSharedSession, 1000);
    window.addEventListener("focus", syncSharedSession);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", syncSharedSession);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [companyId, customer?.customerId, storageKey, token]);

  useEffect(() => {
    if (!token) return;
    const stored = readLocal<StoredCustomerSession | null>(storageKey, null);
    const expiresAt = Number(stored?.expiresAt) || getTokenExpiry(token);
    if (!expiresAt) return;
    const expireSession = () => {
      writeLocal(storageKey, null);
      clearSharedCustomerSession(companyId, token);
      setCustomer(null);
      setToken("");
      setIsLoading(false);
    };
    // Browsers fire setTimeout immediately for delays above ~24.8 days, which
    // would end long sessions at once. Wait in capped steps and re-check.
    let timeout: number | undefined;
    const waitForExpiry = () => {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        expireSession();
        return;
      }
      timeout = window.setTimeout(waitForExpiry, getSafeTimeoutDelay(remaining));
    };
    waitForExpiry();
    return () => window.clearTimeout(timeout);
  }, [companyId, storageKey, token]);

  useEffect(() => {
    if (!token || getTokenExpiry(token)) return;
    let activeController: AbortController | null = null;
    const validateSession = async () => {
      if (activeController) return;
      const controller = new AbortController();
      activeController = controller;
      try {
        await getCustomerProfile(token, controller.signal);
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        if (isExpiredAuthError(error)) {
          writeLocal(storageKey, null);
          clearSharedCustomerSession(companyId, token);
          setCustomer(null);
          setToken("");
          setIsLoading(false);
          return;
        }
        console.error("Could not validate the customer session", error);
      } finally {
        if (activeController === controller) activeController = null;
      }
    };
    const interval = window.setInterval(validateSession, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void validateSession();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      activeController?.abort();
    };
  }, [companyId, storageKey, token]);

  const requestOtp = useCallback(async (input: CustomerOtpInput) => {
    if (!companyId) throw new Error("Restaurant details are not ready. Please try again.");
    await sendCustomerOtp({
      companyId,
      countryCode: input.countryCode,
      mobile: input.mobile,
      isRegistration: input.isRegistration,
      regEmail: input.email || "",
      ...(input.isRegistration
        ? {
            firstName: input.firstName || "",
            dob: input.dob || "",
          }
        : {}),
    });
  }, [companyId]);

  const verifyOtp = useCallback(async (input: CustomerOtpInput & { otp: string }) => {
    if (!companyId) throw new Error("Restaurant details are not ready. Please try again.");
    const verified = await verifyCustomerOtp({
      companyId,
      countryCode: input.countryCode,
      mobile: input.mobile,
      otp: input.otp,
    });
    persistAuthenticatedSession(verified, input);
  }, [companyId, persistAuthenticatedSession]);

  const loginWithGoogle = useCallback(async (idToken: string) => {
    if (!companyId) throw new Error("Restaurant details are not ready. Please try again.");
    if (!idToken.trim()) throw new Error("Google did not provide a valid sign-in token.");

    const authenticated = await loginWithGoogleApi({
      companyId,
      branchId: null,
      idToken,
    });
    persistAuthenticatedSession(authenticated, getGoogleProfileFallback(idToken));
  }, [companyId, persistAuthenticatedSession]);

  const logout = useCallback(async () => {
    const currentToken = token;
    writeLocal(storageKey, null);
    writeLocal(LAST_ORDER_STORAGE_KEY, null);
    clearSharedCustomerSession(companyId);
    clearTableSelection();
    setToken("");
    setCustomer(null);
    if (!currentToken) return;
    try {
      await logoutCustomer(currentToken);
    } catch (error) {
      // The customer is already signed out on both sites; only the server-side
      // revoke failed, so do not report a failed logout.
      console.error("Customer was signed out locally, but the logout request failed", error);
    }
  }, [clearTableSelection, companyId, storageKey, token]);

  const value = useMemo(
    () => ({ customer, token, isLoading, requestOtp, verifyOtp, loginWithGoogle, logout }),
    [customer, token, isLoading, requestOtp, verifyOtp, loginWithGoogle, logout]
  );

  return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>;
}

export function useCustomerAuth(): CustomerAuthContextValue {
  const context = useContext(CustomerAuthContext);
  if (!context) throw new Error("useCustomerAuth must be used within a CustomerAuthProvider");
  return context;
}