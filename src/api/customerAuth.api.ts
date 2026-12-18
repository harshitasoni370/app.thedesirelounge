import { apiClient } from "@/api/axiosClient";
import { normalizeCustomerName } from "@/utils/customerName";

export interface CustomerProfile {
  customerId: string;
  firstName: string;
  lastName: string;
  name: string;
  countryCode: string;
  mobile: string;
  email: string;
  dob: string;
}

export interface CustomerAuthResult {
  token: string;
  profile: CustomerProfile;
}

export interface CustomerProfileFallback {
  firstName?: string;
  lastName?: string;
  name?: string;
  countryCode?: string;
  mobile?: string;
  email?: string;
  dob?: string;
  tableId?: string;
}

interface CustomerOtpRequest {
  companyId: string;
  countryCode: string;
  mobile: string;
  isRegistration: boolean;
  firstName?: string;
  dob?: string;
  regEmail?: string;
}

interface CustomerOtpVerifyRequest {
  companyId: string;
  countryCode: string;
  mobile: string;
  otp: string;
}

interface GoogleLoginRequest {
  companyId: string;
  branchId: string | null;
  idToken: string;
}

function responseLayers(payload: unknown): Record<string, unknown>[] {
  const layers: Record<string, unknown>[] = [];
  const queue: unknown[] = [payload];
  const visited = new Set<object>();
  const nestedKeys = ["data", "Data", "result", "Result", "customer", "Customer", "profile", "Profile"];

  while (queue.length) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || visited.has(current)) continue;
    visited.add(current);
    layers.push(current as Record<string, unknown>);
    for (const key of nestedKeys) {
      const nested = (current as Record<string, unknown>)[key];
      if (nested && typeof nested === "object") queue.push(nested);
    }
  }

  return layers;
}

function readString(layers: Record<string, unknown>[], keys: string[]): string {
  for (const layer of layers) {
    for (const key of keys) {
      const value = layer[key];
      if ((typeof value === "string" || typeof value === "number") && String(value).trim()) {
        return String(value).trim();
      }
    }
  }
  return "";
}

function friendlyAuthMessage(message: string, fallback: string): string {
  const normalized = message.toLowerCase();
  if (/already registered|duplicate|already exists/.test(normalized)) {
    return "This mobile number is already registered. Select Existing User to sign in.";
  }
  if (/invalid|incorrect|expired/.test(normalized) && /otp|verification|code/.test(normalized)) {
    return "That verification code is incorrect or expired. Request a new code and try again.";
  }
  if (/not found|no account|does not exist/.test(normalized) && /customer|account|mobile|phone/.test(normalized)) {
    return "We couldn't find an account for this number. Select New User to register.";
  }
  if (/email/.test(normalized) && /invalid|format/.test(normalized)) {
    return "Enter a valid email address or leave it blank.";
  }
  if (/mobile|phone/.test(normalized) && /invalid|valid|required/.test(normalized)) {
    return "Enter a valid mobile number with its country code.";
  }
  if (/too many|rate limit|try again later/.test(normalized)) {
    return "Too many attempts. Please wait a moment before trying again.";
  }
  return fallback;
}

export function getCustomerAuthError(payload: unknown, fallback: string): string {
  const layers = responseLayers(payload);
  const failed = layers.find((layer) =>
    [layer.success, layer.Success, layer.isSuccess, layer.IsSuccess].some((value) => value === false) ||
    layer.status === false ||
    layer.Status === false ||
    layer.error === true ||
    layer.Error === true
  );
  if (!failed) return "";
  const backendMessage = readString(layers, [
    "message",
    "Message",
    "errorMessage",
    "ErrorMessage",
    "error",
    "Error",
  ]);
  return friendlyAuthMessage(backendMessage, fallback);
}

export function getCustomerAuthErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { status?: number; data?: unknown } }).response;
    const payloadMessage = getCustomerAuthError(response?.data, "");
    if (payloadMessage) return payloadMessage;

    const responseLayersList = responseLayers(response?.data);
    const directMessage = readString(responseLayersList, [
      "message", "Message", "errorMessage", "ErrorMessage", "error", "Error", "title", "Title", "detail", "Detail",
    ]);
    if (directMessage) return friendlyAuthMessage(directMessage, directMessage);

    if (response?.status === 401 || response?.status === 403) {
      return "Your sign-in session could not be verified. Please try again.";
    }
    if (response?.status === 429) {
      return "Too many sign-in attempts. Please wait a moment before trying again.";
    }
    if (response?.status === 400 || response?.status === 422) {
      return "Your details were not accepted. Check the mobile number and restaurant details.";
    }
    if (response?.status && response.status >= 500) {
      return "The customer authentication service is temporarily unavailable. Please try again shortly.";
    }
    return fallback;
  }

  if (error instanceof Error) {
    if (/restaurant details|company|branch/i.test(error.message)) {
      return error.message;
    }
    if (/network error|failed to fetch|timeout|timed out/i.test(error.message)) {
      return "We couldn't connect. Check your internet connection and try again.";
    }
    return friendlyAuthMessage(error.message, error.message || fallback);
  }

  return fallback;
}

export function extractCustomerToken(payload: unknown): string {
  return readString(responseLayers(payload), [
    "customerToken",
    "CustomerToken",
    "accessToken",
    "AccessToken",
    "token",
    "Token",
  ]);
}

export function normalizeCustomerProfile(
  payload: unknown,
  fallback: CustomerProfileFallback = {}
): CustomerProfile {
  const layers = responseLayers(payload);
  const firstName = readString(layers, ["firstName", "FirstName"]) || fallback.firstName || "";
  const lastName = readString(layers, ["lastName", "LastName"]) || fallback.lastName || "";
  const name = normalizeCustomerName(
    firstName,
    lastName,
    readString(layers, ["name", "Name", "fullName", "FullName"]) || fallback.name,
  );

  return {
    customerId: readString(layers, [
      "customerId",
      "CustomerId",
      "customerID",
      "CustomerID",
      "uidCustomerId",
      "UidCustomerId",
      "uidCustomerID",
      "UidCustomerID",
    ]),
    firstName,
    lastName,
    name,
    countryCode: readString(layers, ["countryCode", "CountryCode"]) || fallback.countryCode || "",
    mobile: readString(layers, ["mobile", "Mobile", "phone", "Phone"]) || fallback.mobile || "",
    email: readString(layers, ["email", "Email"]) || fallback.email || "",
    dob: readString(layers, ["dob", "Dob", "dateOfBirth", "DateOfBirth"]) || fallback.dob || "",
  };
}

export async function sendCustomerOtp(payload: CustomerOtpRequest): Promise<unknown> {
  const { companyId, countryCode, mobile, isRegistration } = payload;
  const path = isRegistration
    ? "/customer/CustomerAuthentication"
    : "/customer/CustomerLogin";
  const request = isRegistration
    ? {
        companyId,
        countryCode,
        mobile,
        isRegistration: true,
        firstName: payload.firstName || "",
        dob: payload.dob || "",
        regEmail: payload.regEmail || "",
      }
    : { companyId, countryCode, mobile };
  const response = await apiClient.post(path, request);
  const error = getCustomerAuthError(response.data, "Could not send the verification code.");
  if (error) throw new Error(error);
  return response.data;
}

export async function verifyCustomerOtp(payload: CustomerOtpVerifyRequest): Promise<{
  token: string;
  profile: CustomerProfile;
}> {
  const response = await apiClient.post("/customer/verifyotp", payload);
  const error = getCustomerAuthError(response.data, "The verification code could not be verified.");
  if (error) throw new Error(error);

  const token = extractCustomerToken(response.data);
  if (!token) throw new Error("OTP was accepted, but no customer token was returned.");

  return { token, profile: normalizeCustomerProfile(response.data) };
}

export async function loginWithGoogle(payload: GoogleLoginRequest): Promise<CustomerAuthResult> {
  const response = await apiClient.post("/GoogleAuth/Googlelogin", payload);
  const error = getCustomerAuthError(response.data, "Google sign-in failed. Please try again.");
  if (error) throw new Error(error);

  const token = extractCustomerToken(response.data);
  if (!token) throw new Error("Google sign-in succeeded, but no customer token was returned.");

  return { token, profile: normalizeCustomerProfile(response.data) };
}

export async function getCustomerProfile(
  token: string,
  signal?: AbortSignal,
  fallback: CustomerProfileFallback = {},
): Promise<CustomerProfile> {
  const response = await apiClient.get("/customer/myprofile", {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  const error = getCustomerAuthError(response.data, "Could not load the customer profile.");
  if (error) throw new Error(error);
  return normalizeCustomerProfile(response.data, fallback);
}

export async function logoutCustomer(token: string): Promise<void> {
  const response = await apiClient.post(
    "/customer/logout",
    undefined,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const error = getCustomerAuthError(response.data, "Could not log out.");
  if (error) throw new Error(error);
}
