/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_ENV?: "uat" | "production";
  readonly VITE_API_BASE_URL: string;
  readonly VITE_WAITER_API_BASE_URL?: string;
  readonly VITE_WAITER_API_PROXY_BASE?: string;
  readonly VITE_QR_CONTEXT_API_URL?: string;
  readonly VITE_IMAGE_BASE_URL?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_WEBSITE_DOMAIN?: string;
  readonly VITE_DELIVERY_AREAS?: string;
  readonly VITE_DELIVERY_CHARGE?: string;
  readonly VITE_AI_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.webp" {
  const src: string;
  export default src;
}

declare module "*.lottie" {
  const src: string;
  export default src;
}
