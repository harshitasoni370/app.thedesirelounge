const environment = import.meta.env.VITE_APP_ENV || (import.meta.env.MODE === "production" ? "production" : "uat");
const defaults = {
  uat: {
    apiBaseUrl: "https://fumesandflavoursapi.cylsysuat.com/api",
    imageBaseUrl: "https://fumesandflavoursapi.cylsysuat.com",
  },
  production: {
    apiBaseUrl: "https://restaurents-api.cylsys.com/api",
    imageBaseUrl: "https://restaurents-api.cylsys.com",
  },
}[environment];
const waiterApiBase = (
  import.meta.env.VITE_WAITER_API_BASE_URL || import.meta.env.VITE_API_BASE_URL || defaults.apiBaseUrl
).replace(/\/+$/, "");
const waiterApiUrl = import.meta.env.DEV
  ? (import.meta.env.VITE_WAITER_API_PROXY_BASE || "/waiter-api").replace(/\/+$/, "")
  : waiterApiBase;

// Use Vite's same-origin proxy during local development to avoid browser CORS.
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? "/api" : defaults.apiBaseUrl);
console.log("API Base URL:", apiBaseUrl, "Waiter API URL:", waiterApiUrl, "Environment:", environment);
console.log("AI URL:", import.meta.env.VITE_AI_URL,import.meta.env.VITE_API_BASE_URL);

export const URLS = {
  api: {
    base: apiBaseUrl,
    websiteByDomain: import.meta.env.DEV
      ? "/api/WebsiteUrl/by-domain"
      : `${defaults.apiBaseUrl}/WebsiteUrl/by-domain`,
    qrContext: import.meta.env.DEV
      ? "/api/QR/qrcontext"
      : import.meta.env.VITE_QR_CONTEXT_API_URL || `${apiBaseUrl}/QR/qrcontext`,
    checkDevice: import.meta.env.DEV
      ? "/api/QR/checkDevice"
      : import.meta.env.VITE_CHECK_DEVICE_API_URL || `${apiBaseUrl}/QR/checkDevice`,
    waiterBase: waiterApiUrl,
    imageBase: import.meta.env.VITE_IMAGE_BASE_URL || defaults.imageBaseUrl,
    orderByText:`${import.meta.env.VITE_AI_URL}/text`,
    orderByVoice:`${import.meta.env.VITE_AI_URL}/voice`,
  },
  assets: {
    logo: `${import.meta.env.VITE_IMAGE_BASE_URL || defaults.imageBaseUrl}/DES/Image/Logo/logo.webp`,
  },
  contact: {
    whatsapp: "https://wa.me/971509002202",
    whatsappBooking: (message: string) =>
      `https://wa.me/971509002202?text=${encodeURIComponent(message)}`,
  },
  environment,
};

export const QR_CONTEXT_STORAGE_KEY = "desire_qr_context";
export const TABLE_SESSION_STORAGE_KEY = "tableSessionId";
export const QR_CONTEXT_PARAMS = [
  "tableCode",
  "tableNumber",
  "tableNo",
  "tableName",
  "type",
  "location",
  "name",
  "resturant",
  "restaurant",
] as const;

export const DEFAULT_COUNTRY_CODE = "+971";
export const DEFAULT_RESERVATION_MODULE_ID = "3e340f23-d842-47f0-98e8-b0d458dc22dd";

export const SHORT_PARAM_ALIASES: Record<string, string> = {
  cid: "companyId",
  bid: "branchId",
  tid: "tableId",
  mid: "moduleId",
  mid_event: "momentId",
  sid: "sessionId",
  tn: "tableName",
  cat: "category",
  rc: "reservationCategory",
  rt: "reservationTitle",
  bt: "bookingType",
  s: "step",
  hs: "hideSteps",
  hc: "hideCardIcon",
  gid: "gameId",
  gn: "gameName",
  cn: "categoryName",
  xd: "extraDetails",
  p: "price",
  en: "eventName",
  did: "deviceId",
  sr: "specialRequest",
  cc: "countryCode",
  dob: "dateOfBirth",
  gc: "guestCount",
  mn: "mobile",
  em: "email",
};
