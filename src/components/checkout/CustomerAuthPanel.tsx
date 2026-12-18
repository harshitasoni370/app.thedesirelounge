import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CustomerAuthInput } from "@/components/checkout/CustomerAuthInput";
import { CountryCodeSelect } from "@/components/checkout/CountryCodeSelect";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { useSession } from "@/context/SessionContext";
import { useToast } from "@/context/ToastContext";
import { fetchTables, findMatchingTable, type TableOption } from "@/api/table.api";
import { getCustomerAuthErrorMessage } from "@/api/customerAuth.api";
import { getCountryCallingCode, type CountryCode } from "libphonenumber-js/max";
import { getCountryForCallingCode } from "@/utils/countryCallingCodes";
import { isValidDob, isValidPhone } from "@/utils/checkoutReservation";
import { hasQrFlowContext } from "@/api/axiosClient";

const GOOGLE_IDENTITY_SCRIPT = "https://accounts.google.com/gsi/client";
const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "1070386880094-r0i0kvtvmfo4d8vf30mpokcf1q0cvvqv.apps.googleusercontent.com";

interface GoogleCredentialResponse {
  credential?: string;
}

interface GooglePromptNotification {
  isNotDisplayed: () => boolean;
  isSkippedMoment: () => boolean;
  isDismissedMoment: () => boolean;
}

interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
      }) => void;
      prompt: (notificationCallback?: (notification: GooglePromptNotification) => void) => void;
      renderButton: (
        parent: HTMLElement,
        options: { theme: string; size: string; text: string; width: number }
      ) => void;
    };
  };
}

type GoogleWindow = Window & { google?: GoogleIdentityServices };

function normalizeAuthMobile(countryCode: string, mobile: string): string {
  let normalized = mobile.replace(/\D/g, "");
  if (countryCode === "+971") {
    if (normalized.startsWith("971")) normalized = normalized.slice(3);
    if (normalized.startsWith("0") && normalized.length > 9) normalized = normalized.slice(1);
  }
  return normalized;
}

function formatDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDateYearsBefore(date: Date, years: number): string {
  const year = date.getFullYear() - years;
  const month = date.getMonth();
  const day = Math.min(date.getDate(), new Date(year, month + 1, 0).getDate());
  return formatDateInputValue(new Date(year, month, day));
}

export function CustomerAuthPanel() {
  const { requestOtp, verifyOtp, loginWithGoogle, customer } = useCustomerAuth();
  const {
    session,
    websiteConfig,
    websiteConfigStatus,
    setTableNumber,
    diningSessionEnded,
  } = useSession();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [isRegistration, setIsRegistration] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [country, setCountry] = useState<CountryCode>(
    getCountryForCallingCode(websiteConfig?.countryCode || "+91")
  );
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [dob, setDob] = useState("");
  const [tableId, setTableId] = useState(session.tableId || "");
  const [tables, setTables] = useState<TableOption[]>([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [tableError, setTableError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState({ existing: "", registration: "" });
  const [googleAuthError, setGoogleAuthError] = useState("");
  const googleSignInInProgress = useRef(false);
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const error = isRegistration ? errors.registration : errors.existing;
  const setError = (message: string) => {
    setErrors((current) => ({
      ...current,
      [isRegistration ? "registration" : "existing"]: message,
    }));
  };
  const today = new Date();
  const todayValue = formatDateInputValue(today);
  const earliestDob = getDateYearsBefore(today, 100);
  const latestDob = getDateYearsBefore(today, 16);
  useEffect(() => {
    if (websiteConfig?.countryCode) {
      setCountry(getCountryForCallingCode(websiteConfig.countryCode));
    }
  }, [websiteConfig?.countryCode]);
  const countryCode = `+${getCountryCallingCode(country)}`;
  const branchId = session.branchId || websiteConfig?.branchId;
  const qrTableLocked =
    session.tableSelectedByQr === true && hasQrFlowContext();
  const matchingSessionTable = findMatchingTable(
    tables,
    session.tableId || "",
    session.tableNumber || session.tableName || "",
  );
  const tableLabel = matchingSessionTable?.name || session.tableName || session.tableNumber;
  const selectedTableId = matchingSessionTable?.id || session.tableId || tableId;

  useEffect(() => {
    if (session.source === "qr" && diningSessionEnded) {
      setTableId("");
      return;
    }

    if (matchingSessionTable) {
      setTableId(matchingSessionTable.id);
    } else if (session.tableId) {
      setTableId(session.tableId);
    } else if (!session.tableNumber && !session.tableName) {
      setTableId("");
    }
  }, [
    diningSessionEnded,
    matchingSessionTable,
    session.source,
    session.tableId,
    session.tableName,
    session.tableNumber,
  ]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((seconds) => (seconds <= 1 ? 0 : seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  useEffect(() => {
    if (!branchId) {
      setTables([]);
      setTablesLoading(websiteConfigStatus === "loading");
      setTableError(
        websiteConfigStatus === "loading"
          ? ""
          : "Table list is unavailable until the restaurant branch is identified. You can continue without selecting a table."
      );
      return;
    }

    const controller = new AbortController();
    let active = true;
    setTablesLoading(true);
    setTableError("");
    fetchTables(branchId, controller.signal)
      .then((result) => {
        if (active) setTables(result);
      })
      .catch((fetchError: unknown) => {
        if (!active) return;
        console.error("Could not load registration table options", fetchError);
        setTables([]);
        setTableError("Table list could not be loaded. You can continue without selecting a table.");
      })
      .finally(() => {
        if (active) setTablesLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [branchId, websiteConfigStatus]);

  useEffect(() => {
    if (!customer) return;
    const nextParams = new URLSearchParams(location.search);
    const returnTo = nextParams.get("returnTo");
    if (!returnTo && !nextParams.has("auth")) return;
    if (returnTo && websiteConfig?.digitalLoungeUrl) {
      try {
        const destination = new URL(returnTo);
        const digitalLounge = new URL(websiteConfig.digitalLoungeUrl);
        if (
          ["http:", "https:"].includes(destination.protocol) &&
          !destination.username &&
          !destination.password &&
          destination.origin === digitalLounge.origin &&
          destination.pathname === "/free-wifi"
        ) {
          window.location.assign(destination.href);
          return;
        }
      } catch (error) {
        console.warn("Ignoring an invalid Free Wi-Fi return URL:", error);
      }
    }
    nextParams.delete("auth");
    nextParams.delete("returnTo");
    const safeReturnTo =
      returnTo?.startsWith("/") &&
      !returnTo.startsWith("//") &&
      !returnTo.startsWith("/login")
        ? returnTo
        : `/checkout${nextParams.size ? `?${nextParams.toString()}` : ""}`;
    navigate(safeReturnTo, { replace: true });
  }, [customer, location.search, navigate, websiteConfig?.digitalLoungeUrl]);

  const getOtpInput = () => ({
    countryCode,
    mobile: normalizeAuthMobile(countryCode, mobile),
    isRegistration,
    firstName: name.trim(),
    email: email.trim(),
    dob,
    tableId: selectedTableId,
  });

  const handleGoogleCredential = useCallback(async (idToken: string) => {
    if (googleSignInInProgress.current) return;
    googleSignInInProgress.current = true;
    setGoogleAuthError("");
    setIsSubmitting(true);
    try {
      await loginWithGoogle(idToken);
      showToast("You are now logged in");
    } catch (authError: unknown) {
      setGoogleAuthError(
        getCustomerAuthErrorMessage(authError, "Google sign-in failed. Please try again.")
      );
    } finally {
      googleSignInInProgress.current = false;
      setIsSubmitting(false);
    }
  }, [loginWithGoogle, showToast]);

  useEffect(() => {
    if (otpSent) return;

    let active = true;
    let resizeFrame = 0;
    let lastWidth = 0;
    const button = googleButtonRef.current;
    const googleWindow = window as GoogleWindow;
    function renderGoogleButton() {
      const google = googleWindow.google;
      const width = Math.floor(button?.getBoundingClientRect().width || 0);
      if (!active || !button || !google || width <= 0 || width === lastWidth) return;

      lastWidth = width;
      button.replaceChildren();
      google.accounts.id.renderButton(button, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        width,
      });
    }
    const initializeGoogleSignIn = () => {
      if (!active) return;
      const google = googleWindow.google;
      if (!google) {
        setGoogleAuthError("Google sign-in is unavailable. Please try again later.");
        return;
      }

      google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (response) => {
          if (!active) return;
          if (!response.credential) {
            setGoogleAuthError("Google did not return a sign-in token. Please try again.");
            return;
          }
          void handleGoogleCredential(response.credential);
        },
      });
      renderGoogleButton();
    };
    const scheduleGoogleButtonResize = () => {
      window.cancelAnimationFrame(resizeFrame);
      resizeFrame = window.requestAnimationFrame(renderGoogleButton);
    };
    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(scheduleGoogleButtonResize)
        : null;
    resizeObserver?.observe(button);
    window.addEventListener("resize", scheduleGoogleButtonResize);
    const handleScriptError = () => {
      if (active) setGoogleAuthError("Google sign-in could not be loaded. Please try again.");
    };

    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_IDENTITY_SCRIPT}"]`
    );
    if (googleWindow.google) {
      initializeGoogleSignIn();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.src = GOOGLE_IDENTITY_SCRIPT;
        script.async = true;
        script.defer = true;
      }
      script.addEventListener("load", initializeGoogleSignIn);
      script.addEventListener("error", handleScriptError);
      if (!script.isConnected) document.head.appendChild(script);
    }

    return () => {
      active = false;
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleGoogleButtonResize);
      window.cancelAnimationFrame(resizeFrame);
      script?.removeEventListener("load", initializeGoogleSignIn);
      script?.removeEventListener("error", handleScriptError);
    };
  }, [handleGoogleCredential, otpSent]);

  const handleGoogleSignIn = () => {
    const google = (window as GoogleWindow).google;
    if (!google) {
      setGoogleAuthError("Google sign-in is unavailable. Please try again later.");
      return;
    }

    setGoogleAuthError("");
    setIsSubmitting(true);
    google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        setGoogleAuthError("Google sign-in could not be opened. Please try again or use mobile sign-in.");
        setIsSubmitting(false);
      } else if (notification.isDismissedMoment()) {
        setIsSubmitting(false);
      }
    });
  };

  const handleSendOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!isValidPhone(mobile, countryCode, country)) {
      setError("Enter a valid mobile number.");
      return;
    }
    if (isRegistration) {
      const missingName = !name.trim();
      const missingDob = !dob;
      if (missingName || missingDob) {
        setError(
          missingName && missingDob
            ? "Enter your name and date of birth to register."
            : missingName
              ? "Enter your name to register."
              : "Enter your date of birth to register."
        );
        return;
      }

      if (
        (dob !== todayValue && !isValidDob(dob, todayValue)) ||
        dob < earliestDob
      ) {
        setError("Please enter a valid date of birth.");
        return;
      }
      if (dob > latestDob) {
        setError("You must be at least 16 years old.");
        return;
      }
    }
    if (isRegistration && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address or leave it blank.");
      return;
    }

    setIsSubmitting(true);
    try {
      await requestOtp(getOtpInput());
      setOtp("");
      setOtpSent(true);
      setResendSeconds(30);
      showToast("Verification code sent to your mobile number");
    } catch (authError: unknown) {
      const message = getCustomerAuthErrorMessage(
        authError,
        isRegistration
          ? "We couldn't send a verification code. Check your details and try again."
          : "We couldn't send a verification code. Check your mobile number and try again."
      );
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendSeconds > 0 || isSubmitting) return;
    setError("");
    setIsSubmitting(true);
    try {
      await requestOtp(getOtpInput());
      setOtp("");
      setResendSeconds(30);
      showToast("A new verification code was sent");
    } catch (authError: unknown) {
      const message = getCustomerAuthErrorMessage(
        authError,
        "We couldn't resend the verification code. Please try again."
      );
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!otp.trim()) {
      setError("Enter the verification code.");
      return;
    }
    setIsSubmitting(true);
    try {
      await verifyOtp({ ...getOtpInput(), otp: otp.trim() });
      showToast(isRegistration ? "Your account has been created" : "You are now logged in");
    } catch (authError: unknown) {
      const message = getCustomerAuthErrorMessage(
        authError,
        "The verification code could not be verified. Please try again."
      );
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const changeMobileNumber = () => {
    setOtpSent(false);
    setOtp("");
    setResendSeconds(0);
    setError("");
  };

  const continueAsGuest = () => {
    const nextParams = new URLSearchParams(location.search);
    nextParams.delete("auth");
    nextParams.delete("returnTo");
    nextParams.set("guest", "true");

    navigate({
      pathname: "/checkout",
      search: nextParams.size ? `?${nextParams.toString()}` : "",
    }, { replace: true });
  };

  if (customer) {
    return (
      <div className="customer-auth-panel customer-auth-panel--embedded">
        <p className="checkout__hint" role="status">
          You’re signed in as {customer.name || customer.mobile}. Returning you to your checkout…
        </p>
        {tableLabel && <p className="customer-auth-panel__table">Table: {tableLabel}{qrTableLocked ? " (from QR)" : ""}</p>}
      </div>
    );
  }

  return (
    <div className="customer-auth-panel customer-auth-panel--embedded">
      {tableLabel && (
        <p className="customer-auth-panel__table">
          Table: {tableLabel}{qrTableLocked ? " (selected by QR)" : ""}
        </p>
      )}

      <div className="customer-auth-panel__tabs" role="tablist" aria-label="Account action">
        <button
          type="button"
          className={!isRegistration ? "is-active" : ""}
          role="tab"
          aria-selected={!isRegistration}
          onClick={() => setIsRegistration(false)}
          disabled={otpSent || isSubmitting}
        >
          Existing User
        </button>
        <button
          type="button"
          className={isRegistration ? "is-active" : ""}
          role="tab"
          aria-selected={isRegistration}
          onClick={() => setIsRegistration(true)}
          disabled={otpSent || isSubmitting}
        >
          New User
        </button>
      </div>

      <form
        className="form-panel customer-auth-panel__form"
        onSubmit={otpSent ? handleVerifyOtp : handleSendOtp}
        noValidate
      >
        {isRegistration && !otpSent && (
          <>
            <CustomerAuthInput
              id="customer-name"
              label="Name *"
              placeholder="Enter your name"
              value={name}
              onChange={setName}
              required
              disabled={isSubmitting}
            />
          </>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor="customer-mobile">Mobile Number *</label>
          <div className="field-input field-input--phone">
            <CountryCodeSelect
              country={country}
              onChange={(nextCountry) => setCountry(nextCountry)}
              disabled={isSubmitting || otpSent}
            />
            <input
              id="customer-mobile"
              className="form-input"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="Enter your mobile number"
              value={mobile}
              onChange={(event) => setMobile(event.target.value.replace(/\D/g, ""))}
              maxLength={15}
              required
              disabled={isSubmitting || otpSent}
            />
          </div>
        </div>
        {otpSent && (
          <CustomerAuthInput
            id="customer-otp"
            label="Verification code *"
            placeholder="Enter the OTP sent to your mobile"
            value={otp}
            onChange={setOtp}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            required
            disabled={isSubmitting}
          />
        )}
        {isRegistration && !otpSent && (
          <>
            <CustomerAuthInput
              id="customer-email"
              label="Email ID (optional)"
              placeholder="Enter your email"
              value={email}
              onChange={setEmail}
              type="email"
              disabled={isSubmitting}
            />
            <CustomerAuthInput
              id="customer-dob"
              label="Birthday *"
              value={dob}
              onChange={setDob}
              type="date"
              min={earliestDob}
              max={todayValue}
              required
              disabled={isSubmitting}
            />
            <div className="form-group">
              <label className="form-label" htmlFor="customer-table">Table Number (optional)</label>
              <select
                id="customer-table"
                className="form-select"
                value={selectedTableId}
                disabled={tablesLoading || qrTableLocked || isSubmitting || otpSent}
                onChange={(event) => {
                  const selected = tables.find((table) => table.id === event.currentTarget.value);
                  setTableId(selected?.id || "");
                  setTableNumber(selected?.name || "", selected?.id || "");
                }}
              >
                <option value="">
                  {tablesLoading ? "Loading tables…" : "Select a table"}
                </option>
                {selectedTableId && !tables.some((table) => table.id === selectedTableId) && (
                  <option value={selectedTableId}>{tableLabel || "Selected table"}</option>
                )}
                {tables.map((table) => (
                  <option key={table.id} value={table.id}>{table.name}</option>
                ))}
              </select>
              {tableError && <p className="form-help" role="status">{tableError}</p>}
              {qrTableLocked && (
                <p className="form-help">
                  {diningSessionEnded
                    ? "This dining session has ended. Scan the table QR code again."
                    : "Table selected by QR cannot be changed."}
                </p>
              )}
            </div>
          </>
        )}
        {error && <p className="checkout-inline-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={isSubmitting}>
          {isSubmitting
            ? otpSent ? "Verifying…" : "Sending OTP…"
            : otpSent ? "Verify OTP" : "Send OTP"}
        </button>
        {otpSent && (
          <div className="customer-auth-panel__otp-actions">
            <button
              type="button"
              className="customer-auth-panel__text-button"
              onClick={handleResendOtp}
              disabled={isSubmitting || resendSeconds > 0}
            >
              {resendSeconds > 0 ? `Resend OTP in ${resendSeconds}s` : "Resend OTP"}
            </button>
            <button
              type="button"
              className="customer-auth-panel__text-button"
              onClick={changeMobileNumber}
              disabled={isSubmitting}
            >
              Change mobile number
            </button>
          </div>
        )}
      </form>

      
        <div className="customer-auth-panel__google-divider"><span>or continue with</span></div>
        <div className={`customer-auth-panel__choices${otpSent ? " is-guest-only" : ""}`}>
        {!otpSent && (
          
          <div className="customer-auth-panel__google">
            <div className="customer-auth-panel__google-divider"><span>or continue with</span></div>
            <button
              type="button"
              className="btn btn-primary customer-auth-panel__google-button"
              onClick={handleGoogleSignIn}
              disabled={isSubmitting}
            >
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 38.02 46.98 31.84 46.98 24.55Z" />
                <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a23.9 23.9 0 0 0 0 21.56l7.98-6.19Z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.44-4.89 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
              </svg>
              {isSubmitting ? "Connecting to Google…" : "Continue with Google"}
            </button>
            {googleAuthError && <p className="checkout-inline-error" role="alert">{googleAuthError}</p>}
            
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary customer-auth-panel__guest"
          onClick={continueAsGuest}
          disabled={isSubmitting}
        >
          Continue as Guest
        </button>
      </div>
    </div>
  );
}
