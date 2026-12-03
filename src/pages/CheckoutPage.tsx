import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { MenuBack } from "@/components/layout/MenuBack";
import { Stepper } from "@/components/checkout/Stepper";
import { GuestTypeToggle } from "@/components/checkout/GuestTypeToggle";
import { NewGuestFields } from "@/components/checkout/NewGuestFields";
import { ReturningGuestSummary } from "@/components/checkout/ReturningGuestSummary";
import { BookingSummary } from "@/components/checkout/BookingSummary";
import { NavIcon } from "@/components/ui/Icon";
import { useCart } from "@/context/CartContext";
import { useSession } from "@/context/SessionContext";
import { useToast } from "@/context/ToastContext";
import {
  formatDateTimeInZone,
  generateOrderId,
  getDateTimeInZone,
} from "@/utils/format";
import { readLocal, readSession, removeSession, writeLocal, writeSession } from "@/utils/storage";
import { playOrderNotificationSound, unlockOrderNotificationSound } from "@/utils/orderNotificationSound";
import { getOrderErrorMessage, placeOrder as placeOrderApi } from "@/api/order.api";
import { createReservation } from "@/api/reservation.api";
import { fetchTables, type TableOption } from "@/api/table.api";
import { getCustomerByMobile, getCustomerLookupErrorMessage } from "@/api/customer.api";
import {
  getReservationDetails,
  getLiveSportsDetails,
  getSelectedDetails,
  normalizeDob,
  isValidDob,
  isGuid,
  isValidPhone,
} from "@/utils/checkoutReservation";
import { useCheckoutParams } from "@/hooks/useCheckoutParams";
import { useReturningGuestSync } from "@/hooks/useReturningGuestSync";
import { getCountryCallingCode, type CountryCode } from "libphonenumber-js/max";
import {
  getCountryForCallingCode,
  getTimeZoneForCountry,
} from "@/utils/countryCallingCodes";
import type { CheckoutInfo, GuestType, PlacedOrder } from "@/types/cart.types";
import type { ReservationApiRecord } from "@/types/api.types";
import {
  notifyWhatsApp,
  buildOrderWhatsAppMessage,
  buildReservationWhatsAppMessage,
} from "@/utils/whatsapp";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { checkDevice, selectReturningCustomer, selectDeviceId, selectCheckDeviceStatus } from "@/store/slices/qrContextSlice";

const ORDER_KEY = "ff_last_order_v1";
const RESERVATION_KEY = "ff_last_reservation_v1";
const CHECKOUT_DRAFT_KEY = "ff_checkout_draft_v1";

interface CheckoutDraft {
  guestType?: GuestType;
  name?: string;
  countryCode?: string;
  phone?: string;
  people?: string;
  table?: string;
  selectedTableId?: string;
  dob?: string;
  email?: string;
  reservationDate?: string;
  reservationTime?: string;
  specialRequest?: string;
  momentName?: string;
  phoneReturn?: string;
  tableReturn?: string;
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();

  const { items, isCartReady, count, total, cartId, clearCart, rebuildServerCart, syncServerCart } = useCart();
  const { session, websiteConfig, setTableNumber, deviceId: ctxDeviceId } = useSession();
  const { showToast } = useToast();
  const checkoutDraftKey = `${CHECKOUT_DRAFT_KEY}:${window.location.pathname}${window.location.search}`;
  const [checkoutDraft] = useState<CheckoutDraft | null>(() =>
    readSession<CheckoutDraft | null>(checkoutDraftKey, null)
  );

  const returningFromDevice = useAppSelector(selectReturningCustomer);
  const deviceStatus = useAppSelector(selectCheckDeviceStatus);
  const storeDeviceId = useAppSelector(selectDeviceId);
  const deviceId = storeDeviceId || ctxDeviceId || "";
  const [previousOrder] = useState<PlacedOrder | null>(() =>
    readLocal<PlacedOrder | null>(ORDER_KEY, null)
  );
  const returningMobile = returningFromDevice?.mobile || previousOrder?.customer.phone || "";
  const returningCountryCode =
    returningFromDevice?.countryCode || previousOrder?.customer.countryCode || "";

  // checkDevice only auto-runs once per session (see SessionContext) and
  // its "isReturning" result gets cached in Redux. A "new" guest who just
  // placed their first order IS now a known customer in the backend, but
  // that cached result won't know it — so without this, going back to
  // order again in the same visit still shows "New Here". Call this right
  // after a successful order/reservation from the "new" tab to refresh it.
  const refreshDeviceRecognition = () => {
    if (guestType === "new" && deviceId && session.companyId) {
      dispatch(checkDevice({ deviceId, companyId: session.companyId }));
    }
  };

  // All URL-param reading + derived booking-type flags live here now.
  const p = useCheckoutParams(session, returningFromDevice, websiteConfig?.countryCode || undefined);

  const isReturningGuestFromUrl =
    [p.readParam("guestType"), p.readParam("customerType")].some((v) => v?.toLowerCase() === "returning") ||
    p.readParam("returning") === "true" ||
    p.isReturningParam;

  const initialGuestType: GuestType =
    isReturningGuestFromUrl || Boolean(returningFromDevice) ? "returning" : "new";
  const initialCheckoutGuestType =
    isReturningGuestFromUrl || Boolean(returningFromDevice)
      ? "returning"
      : checkoutDraft?.guestType || initialGuestType;
  const hasReturningGuestProfile =
    initialCheckoutGuestType === "returning" || Boolean(returningFromDevice);
  const explicitCountryCode = p.readParam("countryCode", "CountryCode");
  const initialCountryCode =
    explicitCountryCode ||
    (hasReturningGuestProfile && returningCountryCode) ||
    checkoutDraft?.countryCode ||
    p.urlCountryCode;
  const initialPhoneReturn =
    p.urlPhone ||
    (returningFromDevice?.mobile) ||
    (hasReturningGuestProfile && returningMobile) ||
    checkoutDraft?.phoneReturn ||
    returningMobile;

  // Reservation deep link explicitly marked this guest as returning →
  // on submit we must fire BOTH the reservation API and (if the cart still
  // has items) the order API, in the same submit.
  const isReturningFromReservation = p.isReservationCheckout && p.isReturningParam;

  /*
   * Normal Order: New Here / Returning tabs visible.
   * Reservation: tabs hidden, New Guest form shown directly but
   * returning-customer fields pre-filled.
   */
  const [guestType, setGuestType] = useState<GuestType>(initialCheckoutGuestType);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const [name, setName] = useState(checkoutDraft?.name ?? p.urlName ?? (returningFromDevice?.guestName ?? ""));
  const [countryCode, setCountryCode] = useState(initialCountryCode);
  const [country, setCountry] = useState<CountryCode>(() => getCountryForCallingCode(initialCountryCode));
  const hasCountryCodeOverride = Boolean(explicitCountryCode);
  const [phone, setPhone] = useState(checkoutDraft?.phone ?? p.urlPhone ?? (returningFromDevice?.mobile ?? ""));
  const [people, setPeople] = useState(checkoutDraft?.people ?? p.urlPeople);
  const [table, setTable] = useState(checkoutDraft?.table ?? p.urlTable ?? session.tableNumber ?? "");
  const [selectedTableId, setSelectedTableId] = useState(checkoutDraft?.selectedTableId ?? session.tableId ?? p.readParam("tableId") ?? "");
  const [tables, setTables] = useState<TableOption[]>([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [dob, setDob] = useState(checkoutDraft?.dob ?? p.urlDob ?? normalizeDob(returningFromDevice?.dateOfBirth ?? null));
  const [email, setEmail] = useState(checkoutDraft?.email ?? p.urlEmail);
  const websiteCountry = websiteConfig?.countryCode
    ? getCountryForCallingCode(websiteConfig.countryCode)
    : undefined;
  const selectedTimeZone =
    country === websiteCountry && websiteConfig?.timezone
      ? websiteConfig.timezone
      : getTimeZoneForCountry(country) || websiteConfig?.timezone || undefined;
  const initialDateTime = getDateTimeInZone(selectedTimeZone);
  const today = initialDateTime.date;
  const reservationDateMin =
    p.isLiveSportsReservation && p.urlReservationDate > today ? p.urlReservationDate : today;
  const reservationDateMax = p.isLiveSportsReservation
    ? p.urlReservationEndDate || p.urlReservationDate
    : "";
  const initialReservationDate =
    p.urlReservationDate >= reservationDateMin &&
    (!reservationDateMax || p.urlReservationDate <= reservationDateMax)
      ? p.urlReservationDate
      : reservationDateMin;
  const draftDateIsValid = Boolean(
    checkoutDraft?.reservationDate &&
      checkoutDraft.reservationDate >= reservationDateMin &&
      (!reservationDateMax || checkoutDraft.reservationDate <= reservationDateMax)
  );
  const [reservationDate, setReservationDate] = useState(
    draftDateIsValid ? checkoutDraft!.reservationDate! : initialReservationDate
  );
  const [reservationTime, setReservationTime] = useState(checkoutDraft?.reservationTime ?? initialDateTime.time);
  const [hasEditedReservationDate, setHasEditedReservationDate] = useState(draftDateIsValid);
  const [hasEditedReservationTime, setHasEditedReservationTime] = useState(Boolean(checkoutDraft?.reservationTime));
  const [specialRequest, setSpecialRequest] = useState(checkoutDraft?.specialRequest ?? p.urlSpecialRequest);
  const [momentName, setMomentName] = useState(checkoutDraft?.momentName ?? p.urlMomentName);

  // Returning-guest fields (normal Order flow)
  const [phoneReturn, setPhoneReturn] = useState(initialPhoneReturn);
  const [tableReturn, setTableReturn] = useState(checkoutDraft?.tableReturn ?? p.urlTable ?? session.tableNumber ?? "");

  const handleReservationDateChange = (value: string) => {
    setHasEditedReservationDate(true);
    setReservationDate(value);
  };
  const handleReservationTimeChange = (value: string) => {
    setHasEditedReservationTime(true);
    setReservationTime(value);
  };

  useEffect(() => {
    const currentDateTime = getDateTimeInZone(selectedTimeZone);
    if (!p.isLiveSportsReservation && !hasEditedReservationDate) {
      setReservationDate(
        p.urlReservationDate && p.urlReservationDate >= currentDateTime.date
          ? p.urlReservationDate
          : currentDateTime.date
      );
    }
    if (!hasEditedReservationTime) setReservationTime(currentDateTime.time);
  }, [
    selectedTimeZone,
    hasEditedReservationDate,
    hasEditedReservationTime,
    p.isLiveSportsReservation,
  ]);

  useEffect(() => {
    if (!p.isLiveSportsReservation) return;
    setReservationDate(
      p.urlReservationDate >= reservationDateMin &&
        (!reservationDateMax || p.urlReservationDate <= reservationDateMax)
        ? p.urlReservationDate
        : reservationDateMin
    );
  }, [
    p.isLiveSportsReservation,
    p.urlReservationDate,
    reservationDateMin,
    reservationDateMax,
  ]);

  useEffect(() => {
    if (!session.branchId) {
      setTables([]);
      return;
    }

    let cancelled = false;
    setTablesLoading(true);
    fetchTables(session.branchId)
      .then((result) => {
        if (!cancelled) setTables(result);
      })
      .catch((error) => {
        console.error("Could not load tables", error);
        if (!cancelled) setTables([]);
      })
      .finally(() => {
        if (!cancelled) setTablesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.branchId]);

  useEffect(() => {
    if (tables.length === 0) return;
    const normalizeTableLabel = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^table/, "");
    const selected =
      tables.find((option) => option.id === selectedTableId) ||
      tables.find((option) =>
        [option.name, option.code].some((value) => value && normalizeTableLabel(value) === normalizeTableLabel(table))
      );
    if (!selected) return;
    if (selectedTableId !== selected.id) setSelectedTableId(selected.id);
    if (table !== selected.name) setTable(selected.name);
    if (tableReturn !== selected.name) setTableReturn(selected.name);
  }, [selectedTableId, table, tableReturn, tables]);

  const handleTableChange = (tableId: string) => {
    const selected = tables.find((option) => option.id === tableId);
    setSelectedTableId(tableId);
    setTable(selected?.name || "");
    setTableReturn(selected?.name || "");
  };

  const {
    isLookingUpGuest,
    setIsLookingUpGuest,
    returningCustomer,
    lookedUpPhone,
    lookupError,
    setLookupError,
  } = useReturningGuestSync(
    returningFromDevice,
    session,
    p.reservationCompanyId,
    guestType,
    countryCode,
    country,
    phoneReturn,
    deviceStatus,
    Boolean(explicitCountryCode),
    {
      setName,
      setCountryCode,
      setPhone,
      setPhoneReturn,
      setDob,
      setPeople,
      setTable,
      setTableReturn,
      setGuestType,
    }
  );
  useEffect(() => {
    const configuredCountryCode = websiteConfig?.countryCode;
    if (
      !configuredCountryCode ||
      hasCountryCodeOverride ||
      (returningCountryCode && (guestType === "returning" || initialGuestType === "returning"))
    ) return;
    setCountryCode(configuredCountryCode);
  }, [guestType, hasCountryCodeOverride, initialGuestType, returningCountryCode, websiteConfig?.countryCode]);
  useEffect(() => {
    if (`+${getCountryCallingCode(country)}` !== countryCode) {
      setCountry(getCountryForCallingCode(countryCode, country));
    }
  }, [country, countryCode]);

  const handleCountryChange = (nextCountry: CountryCode) => {
    setCountry(nextCountry);
    setCountryCode(`+${getCountryCallingCode(nextCountry)}`);
  };
  const handleGuestTypeChange = (nextGuestType: GuestType) => {
    setGuestType(nextGuestType);
    if (nextGuestType !== "returning") return;
    if (returningMobile) setPhoneReturn(returningMobile);
    if (returningCountryCode && !hasCountryCodeOverride) {
      setCountryCode(returningCountryCode);
      setCountry(getCountryForCallingCode(returningCountryCode));
    }
  };
  useEffect(() => {
    if (returningFromDevice) {
      setGuestType("returning");
    }
  }, [returningFromDevice]);

  useEffect(() => {
    writeSession(checkoutDraftKey, {
      guestType,
      name,
      countryCode,
      phone,
      people,
      table,
      selectedTableId,
      dob,
      email,
      reservationDate,
      reservationTime,
      specialRequest,
      momentName,
      phoneReturn,
      tableReturn,
    } satisfies CheckoutDraft);
  }, [
    checkoutDraftKey,
    countryCode,
    dob,
    email,
    guestType,
    momentName,
    name,
    people,
    phone,
    phoneReturn,
    reservationDate,
    reservationTime,
    selectedTableId,
    specialRequest,
    table,
    tableReturn,
  ]);

  useEffect(() => {
    if (!isCartReady) return;
    if (items.length === 0 && !p.isReservationCheckout && !p.hasDirectCart) {
      showToast("Add something delicious first");
      navigate("/categories");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCartReady, items.length, p.hasDirectCart, p.isReservationCheckout]);

  const saveReservationConfirmation = (
    record: ReservationApiRecord | null,
    checkout: CheckoutInfo,
    title: string,
    extraDetails: Record<string, unknown>
  ) => {
    writeLocal(ORDER_KEY, null);

    writeLocal(RESERVATION_KEY, {
      reservationNo:
        record?.reservationNo || record?.reservationId || record?.uidReservationId || record?.id || null,
      moduleId: record?.moduleId || p.reservationModuleId,
      moduleName: record?.moduleName || title,
      tableName: record?.tableName || checkout.table || session.tableName || session.tableNumber || null,
      createdAt: new Date().toISOString(),
      reservationTitle: title,
      reservationCategory: p.urlReservationCategory || "RESERVATION",
      returnTo: p.reservationReturnTo,
      reservationDateTime: formatDateTimeInZone(reservationDate, reservationTime, selectedTimeZone),
      guestName: checkout.name || "Guest",
      countryCode: checkout.countryCode,
      mobile: checkout.phone,
      email: email.trim(),
      guestCount: Number(checkout.people) || 1,
      specialRequest: specialRequest.trim(),
      extraDetails,
      deviceId,
    });
  };

  const submitCheckout = async (checkout: CheckoutInfo, resolvedCustomerId?: string | null) => {
    const currentDateTime = getDateTimeInZone(selectedTimeZone);
    const defaultedDate = reservationDate || currentDateTime.date;
    const defaultedTime = reservationTime || currentDateTime.time;

    // Combined submit: reservation deep link said isReturning=true AND the
    // guest still has items in their cart → both APIs fire in this one
    // submit instead of only the reservation one.
    const isCombinedSubmit = isReturningFromReservation && items.length > 0 && Boolean(cartId);

    if (p.isReservationCheckout) {
      if (!p.reservationCompanyId || !p.reservationBranchId) {
        showToast("Session not ready yet — please wait a moment and try again");
        return;
      }

      if (p.isOfferReservation && (!p.urlOfferId || !p.urlOfferName)) {
        showToast("The selected offer is no longer available");
        navigate("/offers");
        return;
      }

      const tableId = isGuid(selectedTableId) ? selectedTableId : p.readParam("tableId");
      const { category, title, extraDetails } = getReservationDetails({ ...p, momentName });

      try {
        const reservation = await createReservation(
          {
            companyId: p.reservationCompanyId,
            branchId: p.reservationBranchId,
            moduleId: p.reservationModuleId,
            ...(p.isCallWaiterRequest ? { isWaiterCall: true } : {}),
            reservationCategory: category,
            guestName: checkout.name || "Guest",
            countryCode: checkout.countryCode,
            mobile: checkout.phone,
            email,
            dateOfBirth: checkout.dob || "",
            guestCount: Number(checkout.people) || 1,
            reservationDateTime: formatDateTimeInZone(defaultedDate, defaultedTime, selectedTimeZone),
            reservationTitle: title,
            ...(isGuid(tableId) ? { tableId } : {}),
            specialRequest,
            deviceId,
            extraDetails,
          },
          p.reservationSessionId,
          deviceId
        );

        saveReservationConfirmation(reservation, checkout, title, extraDetails);

        notifyWhatsApp(
          buildReservationWhatsAppMessage({
            reservationTitle: title,
            restaurantName: websiteConfig?.siteName || websiteConfig?.companyName || undefined,
            guestName: checkout.name || "Guest",
            mobile: checkout.phone,
            countryCode: checkout.countryCode,
            reservationDateTime: `${defaultedDate} ${defaultedTime}`,
            table: checkout.table,
            peopleCount: checkout.people,
          }),
          websiteConfig?.phone,
          websiteConfig?.countryCode
        );

        if (!isCombinedSubmit) {
          refreshDeviceRecognition();
          showToast(`${title} reservation submitted successfully`);
          removeSession(checkoutDraftKey);
          navigate("/confirm");
          return;
        }
        // Combined submit: reservation done, fall through to also place
        // the order below — no navigate/return yet.
      } catch (error) {
        console.error("Could not create reservation", error);
        showToast("Could not submit reservation. Please try again later.");
        return;
      }
    }

    // Regular food order — runs standalone for a normal cart checkout, or
    // as the second half of a combined reservation+order submit.
    if (items.length === 0) {
      if (p.isReservationCheckout) {
        // Combined submit but the cart emptied mid-flight — reservation
        // already succeeded above, nothing left to order.
        refreshDeviceRecognition();
        showToast("Reservation submitted successfully");
        removeSession(checkoutDraftKey);
        navigate("/confirm");
        return;
      }
      showToast("Your cart is empty");
      navigate("/categories");
      return;
    }

    const now = new Date();
    const orderReservationDateTime = formatDateTimeInZone(
      defaultedDate,
      defaultedTime,
      selectedTimeZone
    );

    // Standalone order flow clears any stale reservation confirmation.
    // A combined submit must NOT do this — it would wipe out the
    // reservation confirmation we just saved above.
    if (!isCombinedSubmit) {
      writeLocal(RESERVATION_KEY, null);
    }

    const [firstName, ...rest] = (checkout.name || "Guest").trim().split(" ");

    let orderId: string | null = null;
    let orderNo: string | null = null;
    let orderCartId: string | null = cartId;

    try {
      const syncedCartId = await syncServerCart();
      if (!syncedCartId) {
        if (p.isReservationCheckout) {
          showToast("Reservation submitted successfully");
          removeSession(checkoutDraftKey);
          navigate("/confirm");
        } else {
          showToast("Cart not ready yet — please wait a moment and try again");
        }
        return;
      }
      orderCartId = syncedCartId;

      const orderPayload = {
        sessionId: p.reservationSessionId || session.sessionId,
        cartId: syncedCartId,
        tableId: selectedTableId || p.readParam("tableId") || null,
        firstName: firstName || "Guest",
        lastName: rest.join(" ") || "",
        countryCode: checkout.countryCode,
        mobile: checkout.phone,
        email,
        dob: checkout.dob,
        guestCount: Number(checkout.people) || 1,
        reservationDateTime: orderReservationDateTime,
        companyId: p.reservationCompanyId,
        branchId: p.reservationBranchId,
        deviceId,
      };
      let result;
      try {
        result = await placeOrderApi(orderPayload);
      } catch (error) {
        if (!(error instanceof Error) || !/cart may be empty or invalid/i.test(error.message)) throw error;
        const rebuiltCartId = await rebuildServerCart();
        if (!rebuiltCartId) throw error;
        orderCartId = rebuiltCartId;
        result = await placeOrderApi({ ...orderPayload, cartId: rebuiltCartId });
      }

      orderId = result.orderId;
      orderNo = result.orderNo;
    } catch (err) {
      console.error("Could not place order via API", err);
      const reason = getOrderErrorMessage(err);
      const errorMessage = isCombinedSubmit
        ? `Reservation submitted, but the order could not be placed: ${reason}`
        : reason;
      setOrderError(errorMessage);
      showToast(
        errorMessage
      );
      if (isCombinedSubmit) {
        // Reservation already went through — still take them to confirm.
        removeSession(checkoutDraftKey);
        navigate("/confirm");
      }
      return;
    }

    const order: PlacedOrder = {
      id: orderId || generateOrderId(now),
      createdAt: now.toISOString(),
      count,
      total,
      payment: checkout.payment,
      orderType: checkout.orderType,
      items: [...items],
      customer: {
        ...checkout,
        email: email.trim() || undefined,
        reservationDateTime: formatDateTimeInZone(defaultedDate, defaultedTime, selectedTimeZone),
      },
      companyId: session.companyId,
      branchId: session.branchId,
      tableNumber: checkout.table,
      orderId,
      orderNo,
      customerId: resolvedCustomerId !== undefined
        ? resolvedCustomerId
        : returningCustomer?.customerId || returningFromDevice?.customerId || null,
      cartId: orderCartId,
    };

    writeLocal(ORDER_KEY, order);
    playOrderNotificationSound("placed");

    if (checkout.table) {
      setTableNumber(checkout.table);
    }

    notifyWhatsApp(
      buildOrderWhatsAppMessage({
        orderNo,
        restaurantName: websiteConfig?.siteName || websiteConfig?.companyName || undefined,
        guestName: checkout.name || "Guest",
        mobile: checkout.phone,
        countryCode: checkout.countryCode,
        table: checkout.table,
        peopleCount: checkout.people,
        email: email.trim() || undefined,
        orderDateTime: `${defaultedDate} ${defaultedTime}`,
        items,
        total,
      }),
      websiteConfig?.phone,
      websiteConfig?.countryCode
    );

    clearCart();
    refreshDeviceRecognition();

    if (isCombinedSubmit) {
      showToast("Reservation and order submitted successfully");
    }

    removeSession(checkoutDraftKey);
    navigate("/confirm");
  };

  const placeOrder = async (checkout: CheckoutInfo, resolvedCustomerId?: string | null) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setOrderError(null);
    setIsSubmitting(true);
    try {
      await submitCheckout(checkout, resolvedCustomerId);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (items.length > 0) unlockOrderNotificationSound();

    if (
      p.isLiveSportsReservation &&
      reservationDate &&
      (reservationDate < reservationDateMin ||
        (reservationDateMax && reservationDate > reservationDateMax))
    ) {
      showToast("Choose a reservation date within the fixture dates");
      return;
    }

    if (guestType === "new") {
      if (!isValidDob(dob, today)) {
        showToast("Enter a valid date of birth before today");
        return;
      }
      if (!name || name.trim().length < 2) {
        showToast("Please enter your full name");
        return;
      }
      if (!isValidPhone(phone, countryCode, country)) {
        showToast("Enter a valid mobile number");
        return;
      }
      if (!people) {
        showToast("Select number of guests");
        return;
      }
      if (!reservationDate || !reservationTime) {
        showToast(p.isReservationCheckout ? "Select the reservation date and time" : "Select the order date and time");
        return;
      }
      if (!selectedTableId && !p.readParam("tableId") && !session.tableId) {
        showToast("Enter your table number");
        return;
      }

      placeOrder({
        guestType: "new",
        name: name.trim(),
        countryCode,
        phone,
        people,
        table: table.trim(),
        dob: dob || undefined,
        orderType: "dine-in",
        payment: "cod",
        deviceId,
      });

      return;
    }

    // Use the current form value even when a returning-customer record was preloaded.
    const resolvedPhone = phoneReturn.replace(/\D/g, "");
    const resolvedCountryCode = countryCode;

    if (!isValidPhone(resolvedPhone, resolvedCountryCode, country)) {
      const message = "Enter a valid mobile number";
      setLookupError(message);
      showToast(message);
      return;
    }

    if (!reservationDate || !reservationTime) {
      showToast(p.isReservationCheckout ? "Select the reservation date and time" : "Select the order date and time");
      return;
    }

    if (!selectedTableId && !p.readParam("tableId") && !session.tableId) {
      showToast("Enter your table number");
      return;
    }

    if (!p.reservationCompanyId) {
      showToast("Session not ready yet — please wait a moment and try again");
      return;
    }

    if (p.isReservationCheckout) {
      const currentDateTime = getDateTimeInZone(selectedTimeZone);
      if (!reservationDate) setReservationDate(currentDateTime.date);
      if (!reservationTime) setReservationTime(currentDateTime.time);
      if (!people) setPeople(returningCustomer?.guestCount ? String(returningCustomer.guestCount) : "1");
    }

    handleReturningGuestSubmit();
  };

  const handleReturningGuestSubmit = async () => {
    setIsLookingUpGuest(true);

    try {
      const mobile = phoneReturn.replace(/\D/g, "");
      const lookupKey = `${countryCode}:${mobile}`;

      let customer = returningCustomer;

      if ((!customer || lookedUpPhone !== lookupKey) && mobile) {
        customer = await getCustomerByMobile({
          countryCode,
          mobile,
          companyId: p.reservationCompanyId,
        });
      }

      if (!customer) {
        const message = "No account found for this number. Check it or choose New Here.";
        setLookupError(message);
        showToast(message);
        return;
      }
      await placeOrder({
        guestType: "returning",
        name: `${customer.firstName} ${customer.lastName}`.trim() || "Guest",
        countryCode,
        phone: phoneReturn.trim(),
        people: p.isReservationCheckout
          ? people || (customer.guestCount ? String(customer.guestCount) : undefined)
          : customer.guestCount
            ? String(customer.guestCount)
            : undefined,
        table: tableReturn.trim(),
        dob: customer.dob ? normalizeDob(customer.dob) : undefined,
        orderType: "dine-in",
        payment: "cod",
        deviceId,
      }, customer.customerId || null);
    } catch (err) {
      console.error("Could not look up returning guest", err);
      const message = getCustomerLookupErrorMessage(err);
      setLookupError(message);
      showToast(message);
    } finally {
      setIsLookingUpGuest(false);
    }
  };

  const liveSportsDetails = getLiveSportsDetails(p);
  const selectedDetails = getSelectedDetails(p);

  return (
    <main className="page">
      <Header />
      <MenuBack
        to={p.isReservationCheckout ? p.reservationReturnTo : "/cart"}
        label="Back"
      />

      <div className="checkout checkout--bg">
        <Stepper active="details" hidden={p.isReservationCheckout} />

        <header className="checkout__intro">
          <p className="checkout__eyebrow">Tell us a little</p>
          <h1 className="checkout__title">About You</h1>
          <p className="checkout__hint">
            {p.isCallWaiterRequest
              ? "Just a few details to send your Call Waiter request."
              : "Just a few details to complete your order."}
          </p>
          <span className="checkout__ornament" aria-hidden="true" />
        </header>

        <BookingSummary
          isCallWaiterRequest={p.isCallWaiterRequest}
          isLiveSportsReservation={p.isLiveSportsReservation}
          isCustomMomentReservation={p.isCustomMomentReservation}
          isOfferReservation={p.isOfferReservation}
          liveSportsDetails={liveSportsDetails}
          selectedDetails={selectedDetails}
          momentName={momentName}
          onMomentNameChange={setMomentName}
          urlOfferName={p.urlOfferName}
          urlOfferPrice={p.urlOfferPrice}
          urlOfferDescription={p.urlOfferDescription}
        />

        <GuestTypeToggle guestType={guestType} onChange={handleGuestTypeChange} />

        <form className="form-panel form-panel--checkout" onSubmit={handleSubmit} noValidate>
          {guestType === "new" ? (
            <NewGuestFields
              name={name}
              onNameChange={setName}
              country={country}
              onCountryChange={handleCountryChange}
              phone={phone}
              onPhoneChange={setPhone}
              dob={dob}
              onDobChange={setDob}
              email={email}
              onEmailChange={setEmail}
              people={people}
              onPeopleChange={setPeople}
              table={table}
              tableId={selectedTableId}
              tables={tables}
              tablesLoading={tablesLoading}
              onTableChange={handleTableChange}
              reservationDate={reservationDate}
              today={today}
              reservationDateMin={reservationDateMin}
              reservationDateMax={reservationDateMax}
              onReservationDateChange={handleReservationDateChange}
              reservationTime={reservationTime}
              onReservationTimeChange={handleReservationTimeChange}
              specialRequest={specialRequest}
              onSpecialRequestChange={setSpecialRequest}
              isReservationCheckout={p.isReservationCheckout}
              isLiveSportsReservation={p.isLiveSportsReservation}
              tableRequired={!session.tableId && !p.checkoutParams.get("tableId")}
            />
          ) : (
            <ReturningGuestSummary
              country={country}
              onCountryChange={handleCountryChange}
              mobile={phoneReturn}
              onMobileChange={(value) => {
                setPhoneReturn(value);
                setLookupError(null);
              }}
              lookupError={lookupError}
              onChangeNumber={() => {
                setPhoneReturn("");
                setLookupError(null);
              }}
              table={tableReturn || session.tableNumber || ""}
              tableId={selectedTableId}
              tables={tables}
              tablesLoading={tablesLoading}
              onTableChange={handleTableChange}
              isLiveSportsReservation={p.isLiveSportsReservation}
              isReservationCheckout={p.isReservationCheckout}
              reservationDate={reservationDate}
              today={today}
              reservationDateMin={reservationDateMin}
              reservationDateMax={reservationDateMax}
              reservationTime={reservationTime}
              onReservationDateChange={handleReservationDateChange}
              onReservationTimeChange={handleReservationTimeChange}
            />
          )}

          {orderError && <p className="checkout-inline-error" role="alert">{orderError}</p>}
          <button type="submit" className="btn btn-primary btn-block btn-checkout" disabled={isLookingUpGuest || isSubmitting}>
            {isSubmitting
              ? "Submitting…"
              : isLookingUpGuest
              ? "Checking…"
              : p.isCallWaiterRequest
                ? "Send Call Waiter Request"
              : p.isOfferReservation
                ? "Reserve This Offer"
                : p.isReservationCheckout
                  ? "Reserve Session"
                  : "Complete Your Order"}
            <span aria-hidden="true">→</span>
          </button>

          <p className="form-trust">
            <span className="form-trust__icon" aria-hidden="true">
              <NavIcon name="shield" />
            </span>
            <span>Your details are safe with us and will only be used to complete your dining experience.</span>
          </p>
        </form>
      </div>
    </main>
  );
}