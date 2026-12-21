import { useEffect, useState } from "react";
import { getCustomerByMobile, getCustomerLookupErrorMessage } from "@/api/customer.api";
import { isValidPhone, normalizeDob } from "@/utils/checkoutReservation";
import type { GuestType } from "@/types/cart.types";
import type { CountryCode } from "libphonenumber-js/max";

interface ReturningFromDeviceLike {
  customerId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  guestName?: string | null;
  countryCode?: string | null;
  mobile?: string | null;
  dateOfBirth?: string | null;
}

interface SessionLike {
  tableNumber?: string | null;
}

interface FieldSetters {
  setName: (updater: (prev: string) => string) => void;
  setCountryCode: (updater: (prev: string) => string) => void;
  setPhone: (updater: (prev: string) => string) => void;
  setPhoneReturn: (updater: (prev: string) => string) => void;
  setDob: (updater: (prev: string) => string) => void;
  setPeople: (updater: (prev: string) => string) => void;
  setTable: (updater: (prev: string) => string) => void;
  setTableReturn: (updater: (prev: string) => string) => void;
  setGuestType: (value: GuestType) => void;
}

/**
 * Owns everything related to resolving "who is this returning guest":
 *  - mirrors checkDevice's returningFromDevice into the form fields, then
 *    confirms it against the backend (FIX: used to silently skip this
 *    confirmation if session.companyId wasn't ready yet on first run,
 *    leaving returningCustomer/lookedUpMobile empty even though the name/
 *    phone fields were already filled — causing a false "No account found"
 *    at submit time)
 *  - keeps table / tableReturn in sync once session.tableNumber resolves
 *    (FIX: previously only read once at useState init, so a table number
 *    that arrived asynchronously from SessionContext never auto-filled)
 *  - does the manual mobile-number lookup when there's no device guest
 */
export function useReturningGuestSync(
  returningFromDevice: ReturningFromDeviceLike | null,
  session: SessionLike,
  companyId: string,
  guestType: GuestType,
  countryCode: string,
  country: CountryCode,
  phoneReturn: string,
  deviceStatus: string,
  hasCountryCodeParam: boolean,
  hasSignedInCustomer: boolean,
  fields: FieldSetters
) {
  const [isLookingUpGuest, setIsLookingUpGuest] = useState(
    deviceStatus === "loading" && !hasSignedInCustomer
  );
  const [returningCustomer, setReturningCustomer] =
    useState<Awaited<ReturnType<typeof getCustomerByMobile>>>(null);
  const [lookedUpPhone, setLookedUpPhone] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);

  const {
    setName,
    setCountryCode,
    setPhone,
    setPhoneReturn,
    setDob,
    setPeople,
    setTable,
    setTableReturn,
    setGuestType,
  } = fields;

  // Device-detected guest → pre-fill fields. The normal mobile lookup
  // effect below verifies this number and any number the guest changes it to.
  useEffect(() => {
    if (!returningFromDevice) return;

    setGuestType("returning");

    if (returningFromDevice.guestName) {
      setName((prev) => prev || returningFromDevice.guestName!);
    }
    if (returningFromDevice.countryCode && !hasCountryCodeParam) {
      setCountryCode((prev) =>
        prev === returningFromDevice.countryCode ? prev : returningFromDevice.countryCode!
      );
    }
    if (returningFromDevice.mobile) {
      setPhone((prev) => prev || returningFromDevice.mobile!);
      setPhoneReturn((prev) => prev || returningFromDevice.mobile!);
    }
    if (returningFromDevice.dateOfBirth) {
      setDob((prev) => prev || normalizeDob(returningFromDevice.dateOfBirth));
    }

  }, [
    returningFromDevice?.customerId,
    returningFromDevice?.guestName,
    returningFromDevice?.countryCode,
    returningFromDevice?.mobile,
    returningFromDevice?.dateOfBirth,
    hasCountryCodeParam,
  ]);

  // Table number can resolve after mount — keep it synced.
  useEffect(() => {
    if (!session.tableNumber) return;
    setTable((prev) => prev || session.tableNumber!);
    setTableReturn((prev) => prev || session.tableNumber!);
  }, [session.tableNumber]);

  // Verify the current number, including a replacement for a device-detected number.
  useEffect(() => {
    const mobile = phoneReturn.replace(/\D/g, "");

    setReturningCustomer(null);
    setLookedUpPhone("");
    setLookupError(null);

    if (
      guestType !== "returning" ||
      hasSignedInCustomer ||
      !companyId ||
      !isValidPhone(mobile, countryCode, country)
    ) {
      setIsLookingUpGuest(deviceStatus === "loading" && !hasSignedInCustomer);
      return;
    }

    let cancelled = false;
    const lookupKey = `${countryCode}:${mobile}`;
    setIsLookingUpGuest(true);

    const timer = window.setTimeout(() => {
      getCustomerByMobile({ countryCode, mobile, companyId })
        .then((customer) => {
          if (cancelled) return;

          setReturningCustomer(customer);
          setLookedUpPhone(lookupKey);
          if (!customer) {
            setLookupError("No account found for this number. Check it or choose New Here.");
            return;
          }

          const fullName = `${customer.firstName ?? ""} ${customer.lastName ?? ""}`.trim();
          setName(() => fullName);
          setDob(() => (customer.dob ? normalizeDob(customer.dob) : ""));
          setPeople(() => (customer.guestCount ? String(customer.guestCount) : ""));
        })
        .catch((error) => {
          if (cancelled) return;
          console.error("Could not look up returning guest", error);
          setLookupError(getCustomerLookupErrorMessage(error));
        })
        .finally(() => {
          if (!cancelled) setIsLookingUpGuest(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [companyId, country, countryCode, deviceStatus, guestType, hasSignedInCustomer, phoneReturn]);

  return {
    isLookingUpGuest,
    setIsLookingUpGuest,
    returningCustomer,
    lookedUpPhone,
    lookupError,
    setLookupError,
  };
}