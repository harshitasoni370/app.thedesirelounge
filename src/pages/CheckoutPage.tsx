import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { MenuBack } from "@/components/layout/MenuBack";
import { GuestTypeToggle } from "@/components/checkout/GuestTypeToggle";
import { NewGuestFields } from "@/components/checkout/NewGuestFields";
import { ReturningGuestSummary } from "@/components/checkout/ReturningGuestSummary";
import { CustomerAuthPanel } from "@/components/checkout/CustomerAuthPanel";
import { CustomerAddressBook } from "@/components/checkout/CustomerAddressBook";
import { PrivateExperienceEnquiryForm } from "@/components/checkout/PrivateExperienceEnquiryForm";
import { BookingSummary } from "@/components/checkout/BookingSummary";
import { NavIcon } from "@/components/ui/Icon";
import { useCart } from "@/context/CartContext";
import { useSession } from "@/context/SessionContext";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { useToast } from "@/context/ToastContext";
import {
  formatDateTimeInZone,
  formatTimeInZone,
  formatAED,
  generateOrderId,
  getDateTimeInZone,
} from "@/utils/format";
import {
  readLocal,
  readSession,
  removeSession,
  writeLocal,
  writeSession,
} from "@/utils/storage";
import {
  playOrderNotificationSound,
  unlockOrderNotificationSound,
} from "@/utils/orderNotificationSound";
import {
  getOrderErrorMessage,
  placeOrder as placeOrderApi,
} from "@/api/order.api";
import {
  fetchOrderTypes,
  getOrderTypesErrorMessage,
  type OrderTypeOption,
} from "@/api/orderType.api";
import {
  createReservation,
  getReservationErrorMessage,
} from "@/api/reservation.api";
import {
  fetchTables,
  findMatchingTable,
  type TableOption,
} from "@/api/table.api";
import {
  createGuest,
  getCustomerByMobile,
  getCustomerLookupErrorMessage,
} from "@/api/customer.api";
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
import { normalizeCustomerName } from "@/utils/customerName";
import { getOrCreateDeviceId } from "@/utils/deviceId";
import { hasQrFlowContext } from "@/api/axiosClient";
import type {
  CheckoutInfo,
  CustomerAddress,
  GuestType,
  OrderType,
  PlacedOrder,
} from "@/types/cart.types";
import {
  getDeliveryPolicy,
  isAddressServiceable,
} from "@/utils/deliveryPolicy";
import {
  buildOrderWhatsAppMessage,
  buildReservationWhatsAppMessage,
  notifyWhatsApp,
} from "@/utils/whatsapp";
import type {
  PlaceOrderRequest,
  ReservationApiRecord,
} from "@/types/api.types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  checkDevice,
  selectReturningCustomer,
  selectDeviceId,
  selectCheckDeviceStatus,
} from "@/store/slices/qrContextSlice";

const ORDER_KEY = "ff_last_order_v1";
const RESERVATION_KEY = "ff_last_reservation_v1";
const CHECKOUT_DRAFT_KEY = "ff_checkout_draft_v1";
const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  "dine-in": "Dine-In",
  takeaway: "Takeaway",
  "home-delivery": "Home Delivery",
};

interface CheckoutDraft {
  guestType?: GuestType;
  orderType?: OrderType;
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
  pickupTime?: string;
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useAppDispatch();

  const { items, isCartReady, count, total, clearCart, rebuildServerCart } =
    useCart();
  const {
    session,
    websiteConfig,
    setTableNumber,
    diningSessionEnded,
    deviceId: ctxDeviceId,
  } = useSession();
  const {
    customer: signedInCustomer,
    token: customerAuthToken,
    isLoading: isCustomerAuthLoading,
  } = useCustomerAuth();
  const qrTableSelected =
    session.tableSelectedByQr === true && hasQrFlowContext();
  const { showToast } = useToast();
  const checkoutDraftKey = `${CHECKOUT_DRAFT_KEY}:${window.location.pathname}${window.location.search}`;
  const [checkoutDraft] = useState<CheckoutDraft | null>(() =>
    readSession<CheckoutDraft | null>(checkoutDraftKey, null),
  );

  const returningFromDevice = useAppSelector(selectReturningCustomer);
  const deviceStatus = useAppSelector(selectCheckDeviceStatus);
  const storeDeviceId = useAppSelector(selectDeviceId);
  const deviceId =
    storeDeviceId || ctxDeviceId || getOrCreateDeviceId(location.search);
  const [previousOrder] = useState<PlacedOrder | null>(() =>
    readLocal<PlacedOrder | null>(ORDER_KEY, null),
  );
  const returningMobile =
    returningFromDevice?.mobile ||
    signedInCustomer?.mobile ||
    previousOrder?.customer.phone ||
    "";
  const returningCountryCode =
    returningFromDevice?.countryCode ||
    signedInCustomer?.countryCode ||
    previousOrder?.customer.countryCode ||
    "";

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
  const p = useCheckoutParams(
    session,
    returningFromDevice,
    websiteConfig?.countryCode || undefined,
  );
  // const isAuthOnly =
  //   p.checkoutParams.get("auth") === "login" && !p.isReservationCheckout;

  // Seedha URL se padho, taaki header click par turant update ho
  const isAuthOnly =
    new URLSearchParams(location.search).get("auth") === "login";
  const isGuestCheckout = p.readParam("guest") === "true";
  const guestCompanyId =
    session.companyId ||
    websiteConfig?.companyId ||
    p.reservationCompanyId ||
    "";

  const isReturningGuestFromUrl =
    [p.readParam("guestType"), p.readParam("customerType")].some(
      (v) => v?.toLowerCase() === "returning",
    ) ||
    p.readParam("returning") === "true" ||
    p.isReturningParam;

  const initialGuestType: GuestType =
    !isGuestCheckout &&
    (isReturningGuestFromUrl ||
      Boolean(returningFromDevice) ||
      Boolean(signedInCustomer))
      ? "returning"
      : "new";
  const initialCheckoutGuestType: GuestType = isGuestCheckout
    ? "new"
    : isReturningGuestFromUrl ||
        Boolean(returningFromDevice) ||
        Boolean(signedInCustomer)
      ? "returning"
      : checkoutDraft?.guestType || initialGuestType;
  const hasReturningGuestProfile =
    !isGuestCheckout &&
    (initialCheckoutGuestType === "returning" || Boolean(returningFromDevice));
  const explicitCountryCode = p.readParam("countryCode", "CountryCode");
  const initialCountryCode =
    explicitCountryCode ||
    (hasReturningGuestProfile && returningCountryCode) ||
    checkoutDraft?.countryCode ||
    p.urlCountryCode;
  const initialPhoneReturn =
    p.urlPhone ||
    returningFromDevice?.mobile ||
    (hasReturningGuestProfile && returningMobile) ||
    checkoutDraft?.phoneReturn ||
    returningMobile;

  // Reservation deep link explicitly marked this guest as returning →
  // on submit we must fire BOTH the reservation API and (if the cart still
  // has items) the order API, in the same submit.
  const isReturningFromReservation =
    p.isReservationCheckout && p.isReturningParam;

  /*
   * Normal Order: New Here / Returning tabs visible.
   * Reservation: tabs hidden, New Guest form shown directly but
   * returning-customer fields pre-filled.
   */
  const [guestType, setGuestType] = useState<GuestType>(
    initialCheckoutGuestType,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const previousSessionTableRef = useRef({
    tableId: session.tableId,
    tableNumber: session.tableNumber,
    tableName: session.tableName,
  });
  const [orderError, setOrderError] = useState<string | null>(null);

  const [name, setName] = useState(
    checkoutDraft?.name ??
      p.urlName ??
      returningFromDevice?.guestName ??
      signedInCustomer?.name ??
      "",
  );
  const [countryCode, setCountryCode] = useState(initialCountryCode);
  const [country, setCountry] = useState<CountryCode>(() =>
    getCountryForCallingCode(initialCountryCode),
  );
  const hasCountryCodeOverride = Boolean(explicitCountryCode);
  const [phone, setPhone] = useState(
    checkoutDraft?.phone ??
      p.urlPhone ??
      returningFromDevice?.mobile ??
      signedInCustomer?.mobile ??
      "",
  );
  const [people, setPeople] = useState(checkoutDraft?.people ?? p.urlPeople);
  const [table, setTable] = useState(
    session.tableNumber ||
      session.tableName ||
      checkoutDraft?.table ||
      p.urlTable ||
      "",
  );
  const [selectedTableId, setSelectedTableId] = useState(
    session.tableId ||
      p.readParam("tableId") ||
      checkoutDraft?.selectedTableId ||
      "",
  );
  const [tables, setTables] = useState<TableOption[]>([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [dob, setDob] = useState(
    checkoutDraft?.dob ??
      p.urlDob ??
      normalizeDob(
        returningFromDevice?.dateOfBirth ?? signedInCustomer?.dob ?? null,
      ),
  );
  const [email, setEmail] = useState(
    checkoutDraft?.email ?? p.urlEmail ?? signedInCustomer?.email ?? "",
  );
  const websiteCountry = websiteConfig?.countryCode
    ? getCountryForCallingCode(websiteConfig.countryCode)
    : undefined;
  const selectedTimeZone =
    country === websiteCountry && websiteConfig?.timezone
      ? websiteConfig.timezone
      : getTimeZoneForCountry(country) || websiteConfig?.timezone || undefined;
  // Messages to the restaurant always use the restaurant's own time zone.
  const restaurantTimeZone =
    websiteConfig?.timezone ||
    (websiteCountry ? getTimeZoneForCountry(websiteCountry) : undefined);
  const initialDateTime = getDateTimeInZone(selectedTimeZone);
  const today = initialDateTime.date;
  const reservationDateMin =
    p.isLiveSportsReservation && p.urlReservationDate > today
      ? p.urlReservationDate
      : today;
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
    (!reservationDateMax ||
      checkoutDraft.reservationDate <= reservationDateMax),
  );
  const [reservationDate, setReservationDate] = useState(
    draftDateIsValid ? checkoutDraft!.reservationDate! : initialReservationDate,
  );
  const [reservationTime, setReservationTime] = useState(
    checkoutDraft?.reservationTime ?? initialDateTime.time,
  );
  const [hasEditedReservationDate, setHasEditedReservationDate] =
    useState(draftDateIsValid);
  const [hasEditedReservationTime, setHasEditedReservationTime] = useState(
    Boolean(checkoutDraft?.reservationTime),
  );
  const [specialRequest, setSpecialRequest] = useState(
    checkoutDraft?.specialRequest ?? p.urlSpecialRequest,
  );
  const [momentName, setMomentName] = useState(
    checkoutDraft?.momentName ?? p.urlMomentName,
  );
  const [orderType, setOrderType] = useState<OrderType>("dine-in");
  const [orderTypeOptions, setOrderTypeOptions] = useState<OrderTypeOption[]>(
    [],
  );
  const [orderTypesLoading, setOrderTypesLoading] = useState(false);
  const [orderTypesError, setOrderTypesError] = useState<string | null>(null);
  const [pickupTime, setPickupTime] = useState(checkoutDraft?.pickupTime ?? "");
  const [deliveryAddress, setDeliveryAddress] =
    useState<CustomerAddress | null>(null);
  const deliveryPolicy = getDeliveryPolicy(websiteConfig?.raw);

  useEffect(() => {
    const companyId = p.reservationCompanyId;
    const branchId = p.reservationBranchId;
    if (!companyId || !branchId) {
      setOrderTypeOptions([]);
      setOrderTypesLoading(false);
      setOrderTypesError(
        "Restaurant details are not available. Please reopen the menu and try again.",
      );
      return;
    }

    let cancelled = false;
    setOrderTypeOptions([]);
    setOrderTypesLoading(true);
    setOrderTypesError(null);
    fetchOrderTypes(companyId, branchId)
      .then((options) => {
        if (cancelled) return;
        setOrderTypeOptions(options);
        if (options.length === 0) {
          setOrderTypesError("No order types are available for this branch.");
          return;
        }
        setOrderType((current) =>
          options.some((option) => option.value === current)
            ? current
            : options[0].value,
        );
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error("Could not load order types", error);
          setOrderTypesError(getOrderTypesErrorMessage(error));
        }
      })
      .finally(() => {
        if (!cancelled) setOrderTypesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [p.reservationBranchId, p.reservationCompanyId]);
  const deliveryServiceable = Boolean(
    deliveryAddress &&
    isAddressServiceable(
      deliveryAddress.area,
      deliveryAddress.emirate,
      deliveryPolicy.serviceableAreas,
    ),
  );
  const availableOrderTypeOptions = orderTypeOptions;
  const hasSelectedOrderType = availableOrderTypeOptions.some(
    (option) => option.value === orderType,
  );
  const signInForDelivery = () => {
    const nextParams = new URLSearchParams(location.search);
    nextParams.delete("guest");
    nextParams.set("auth", "login");
    navigate(
      {
        pathname: "/checkout",
        search: nextParams.size ? `?${nextParams.toString()}` : "",
      },
      { replace: true },
    );
  };
  useEffect(() => {
    if (availableOrderTypeOptions.length === 0) return;
    if (
      !availableOrderTypeOptions.some((option) => option.value === orderType)
    ) {
      setOrderType(availableOrderTypeOptions[0].value);
    }
  }, [availableOrderTypeOptions, orderType]);
  const deliveryCharge =
    orderType === "home-delivery" && deliveryServiceable
      ? deliveryPolicy.deliveryCharge || 0
      : 0;
  const finalTotal = total + deliveryCharge;
  const restrictedCartItem = items.find(
    (item) =>
      (orderType === "takeaway" && item.restrictedForTakeaway) ||
      (orderType === "home-delivery" && item.restrictedForDelivery),
  );

  // Returning-guest fields (normal Order flow)
  const [phoneReturn, setPhoneReturn] = useState(initialPhoneReturn);
  const phoneReturnEdited = useRef(false);
  const returningPhone = phoneReturn.trim() || signedInCustomer?.mobile || "";
  const isReturningPhoneValid = isValidPhone(
    returningPhone,
    countryCode,
    country,
  );
  const [tableReturn, setTableReturn] = useState(
    session.tableNumber ||
      session.tableName ||
      checkoutDraft?.tableReturn ||
      p.urlTable ||
      "",
  );

  useEffect(() => {
    const previous = previousSessionTableRef.current;
    if (
      previous.tableId === session.tableId &&
      previous.tableNumber === session.tableNumber &&
      previous.tableName === session.tableName
    )
      return;

    previousSessionTableRef.current = {
      tableId: session.tableId,
      tableNumber: session.tableNumber,
      tableName: session.tableName,
    };
    const sharedTableName = session.tableNumber || session.tableName || "";
    setSelectedTableId(session.tableId || "");
    setTable(sharedTableName);
    setTableReturn(sharedTableName);
  }, [session.tableId, session.tableName, session.tableNumber]);

  useEffect(() => {
    if (!signedInCustomer) return;
    if (!name && signedInCustomer.name) setName(signedInCustomer.name);
    if (!phone && signedInCustomer.mobile) setPhone(signedInCustomer.mobile);
    if (signedInCustomer.mobile && !phoneReturnEdited.current) {
      setPhoneReturn(signedInCustomer.mobile);
    }
    if (!dob && signedInCustomer.dob)
      setDob(normalizeDob(signedInCustomer.dob));
    if (!email && signedInCustomer.email) setEmail(signedInCustomer.email);
    if (!hasCountryCodeOverride && signedInCustomer.countryCode) {
      setCountryCode(signedInCustomer.countryCode);
      setCountry(getCountryForCallingCode(signedInCustomer.countryCode));
    }
    setGuestType("returning");
  }, [
    dob,
    email,
    hasCountryCodeOverride,
    name,
    phone,
    phoneReturn,
    signedInCustomer,
  ]);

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
          : currentDateTime.date,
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
        : reservationDateMin,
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
    const selected = findMatchingTable(tables, selectedTableId, table);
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
    setTableNumber(selected?.name || "", selected?.id || "");
  };

  const {
    isLookingUpGuest,
    setIsLookingUpGuest,
    returningCustomer,
    lookedUpPhone,
    lookupError,
    setLookupError,
  } = useReturningGuestSync(
    isGuestCheckout ? null : returningFromDevice,
    session,
    p.reservationCompanyId,
    guestType,
    countryCode,
    country,
    phoneReturn,
    deviceStatus,
    Boolean(explicitCountryCode),
    Boolean(signedInCustomer?.customerId),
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
    },
  );
  useEffect(() => {
    const configuredCountryCode = websiteConfig?.countryCode;
    if (
      !configuredCountryCode ||
      hasCountryCodeOverride ||
      (returningCountryCode &&
        (guestType === "returning" || initialGuestType === "returning"))
    )
      return;
    setCountryCode(configuredCountryCode);
  }, [
    guestType,
    hasCountryCodeOverride,
    initialGuestType,
    returningCountryCode,
    websiteConfig?.countryCode,
  ]);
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
    if (returningFromDevice && !isGuestCheckout) {
      setGuestType("returning");
    }
  }, [isGuestCheckout, returningFromDevice]);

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
      orderType,
      pickupTime,
    } satisfies CheckoutDraft);
  }, [
    checkoutDraftKey,
    countryCode,
    dob,
    email,
    guestType,
    momentName,
    orderType,
    name,
    people,
    phone,
    phoneReturn,
    pickupTime,
    reservationDate,
    reservationTime,
    selectedTableId,
    specialRequest,
    table,
    tableReturn,
  ]);

  useEffect(() => {
    if (isAuthOnly) return;
    if (!isCartReady) return;
    if (items.length === 0 && !p.isReservationCheckout && !p.hasDirectCart) {
      showToast("Add something delicious first");
      navigate("/categories");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isAuthOnly,
    isCartReady,
    items.length,
    p.hasDirectCart,
    p.isReservationCheckout,
  ]);

  const saveReservationConfirmation = (
    record: ReservationApiRecord | null,
    checkout: CheckoutInfo,
    title: string,
    extraDetails: Record<string, unknown>,
  ) => {
    writeLocal(ORDER_KEY, null);

    writeLocal(RESERVATION_KEY, {
      reservationNo:
        record?.reservationNo ||
        record?.reservationId ||
        record?.uidReservationId ||
        record?.id ||
        null,
      moduleId: record?.moduleId || p.reservationModuleId,
      moduleName: record?.moduleName || title,
      tableName:
        record?.tableName ||
        checkout.table ||
        session.tableName ||
        session.tableNumber ||
        null,
      createdAt: new Date().toISOString(),
      reservationTitle: title,
      reservationCategory: p.urlReservationCategory || "RESERVATION",
      returnTo: p.reservationReturnTo,
      reservationDateTime: formatDateTimeInZone(
        reservationDate,
        reservationTime,
        selectedTimeZone,
      ),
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

  const submitCheckout = async (
    submittedCheckout: CheckoutInfo,
    resolvedCustomerId?: string | null,
  ) => {
    const checkout = {
      ...submittedCheckout,
      name: normalizeCustomerName("", "", submittedCheckout.name) || "Guest",
    };
    const currentDateTime = getDateTimeInZone(selectedTimeZone);
    const defaultedDate = reservationDate || currentDateTime.date;
    const defaultedTime = reservationTime || currentDateTime.time;

    // Combined submit: reservation deep link said isReturning=true AND the
    // guest still has items in their cart → both APIs fire in this one
    // submit instead of only the reservation one.
    const isCombinedSubmit = isReturningFromReservation && items.length > 0;
    let guestCustomerId: string | null = null;
    let reservationWhatsAppMessage: string | null = null;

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

      const tableId = isGuid(selectedTableId)
        ? selectedTableId
        : p.readParam("tableId");
      const { title, extraDetails } = getReservationDetails({
        ...p,
        momentName,
      });

      try {
        let reservationCustomerId = signedInCustomer?.customerId ?? null;
        if (!reservationCustomerId) {
          if (!deviceId) {
            throw new Error(
              "Guest reservation session is not ready. Please reopen the reservation and try again.",
            );
          }
          guestCustomerId = await createGuest({
            companyId: p.reservationCompanyId,
            deviceId,
          });
          reservationCustomerId = guestCustomerId;
        }

        const reservation = await createReservation(
          {
            companyId: p.reservationCompanyId,
            branchId: p.reservationBranchId,
            moduleId: p.reservationModuleId,
            customerId: reservationCustomerId,
            guestCount: Number(checkout.people) || 1,
            reservationDateTime: formatDateTimeInZone(
              defaultedDate,
              defaultedTime,
              selectedTimeZone,
            ),
            reservationTitle: p.urlPackageName ? title : null,
            ...(isGuid(tableId) ? { tableId } : {}),
            specialRequest,
            deviceId,
            extraDetails,
          },
          p.reservationSessionId,
          deviceId,
        );

        saveReservationConfirmation(reservation, checkout, title, extraDetails);
        reservationWhatsAppMessage = buildReservationWhatsAppMessage({
          reservationTitle: title,
          restaurantName:
            websiteConfig?.siteName || websiteConfig?.companyName || undefined,
          guestName: checkout.name || "Guest",
          mobile: checkout.phone,
          countryCode: checkout.countryCode,
          reservationDateTime: formatTimeInZone(
            formatDateTimeInZone(
              defaultedDate,
              defaultedTime,
              selectedTimeZone,
            ),
            selectedTimeZone,
          ),
          table: checkout.table,
          peopleCount: checkout.people,
        });

        if (!isCombinedSubmit) {
          notifyWhatsApp(
            reservationWhatsAppMessage,
            websiteConfig?.phone,
            websiteConfig?.countryCode,
          );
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
        showToast(getReservationErrorMessage(error));
        return;
      }
    }

    // Regular food order — runs standalone for a normal cart checkout, or
    // as the second half of a combined reservation+order submit.
    if (items.length === 0) {
      if (p.isReservationCheckout) {
        // Combined submit but the cart emptied mid-flight — reservation
        // already succeeded above, nothing left to order.
        if (reservationWhatsAppMessage) {
          notifyWhatsApp(
            reservationWhatsAppMessage,
            websiteConfig?.phone,
            websiteConfig?.countryCode,
          );
        }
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
      selectedTimeZone,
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
    let orderCartId: string | null = null;

    try {
      const syncedCartId = await rebuildServerCart();
      if (!syncedCartId) {
        if (p.isReservationCheckout) {
          if (reservationWhatsAppMessage) {
            notifyWhatsApp(
              reservationWhatsAppMessage,
              websiteConfig?.phone,
              websiteConfig?.countryCode,
            );
          }
          showToast("Reservation submitted successfully");
          removeSession(checkoutDraftKey);
          navigate("/confirm");
        } else {
          showToast("Cart not ready yet — please wait a moment and try again");
        }
        return;
      }
      orderCartId = syncedCartId;

      const selectedOrderType = availableOrderTypeOptions.find(
        (option) => option.value === checkout.orderType,
      );
      if (!selectedOrderType) {
        throw new Error(
          orderTypesError ||
            "The selected order type is unavailable for this branch.",
        );
      }
      let customerId =
        resolvedCustomerId ?? signedInCustomer?.customerId ?? null;
      if (!signedInCustomer) {
        if (!guestCompanyId) {
          throw new Error(
            "Restaurant details are unavailable for guest checkout. Please return to the menu and try again.",
          );
        }
        guestCustomerId ??= await createGuest({
          companyId: guestCompanyId,
          deviceId,
        });
        customerId = isGuestCheckout
          ? guestCustomerId
          : (customerId ?? guestCustomerId);
      }
      const tableId =
        selectedTableId ||
        p.readParam("tableId") ||
        session.tableId ||
        undefined;
      const pickupTime = checkout.pickupTime
        ? `${new Date().toISOString().slice(0, 10)}T${checkout.pickupTime}:00`
        : undefined;
      const addressId = checkout.deliveryAddress?.serverAddressId
        ? checkout.deliveryAddress.serverAddressId
        : undefined;
      const orderPayload: PlaceOrderRequest = {
        orderTypeId: selectedOrderType.id,
        cartId: syncedCartId,
        customerId,
        branchId: p.reservationBranchId,
        ...(checkout.orderType === "dine-in" && tableId ? { tableId } : {}),
        ...(checkout.orderType === "takeaway" && pickupTime
          ? { pickupTime }
          : {}),
        ...(checkout.orderType === "home-delivery" && addressId
          ? { addressId }
          : {}),
      };
      const result = await placeOrderApi(
        orderPayload,
        signedInCustomer ? customerAuthToken : null,
      );

      orderId = result.orderId;
      orderNo = result.orderNo;
    } catch (err) {
      console.error("Could not place order via API", err);
      const reason = getOrderErrorMessage(err);
      const errorMessage = isCombinedSubmit
        ? `Reservation submitted, but the order could not be placed: ${reason}`
        : reason;
      setOrderError(errorMessage);
      showToast(errorMessage);
      if (isCombinedSubmit) {
        // Reservation already went through — still take them to confirm.
        if (reservationWhatsAppMessage) {
          notifyWhatsApp(
            reservationWhatsAppMessage,
            websiteConfig?.phone,
            websiteConfig?.countryCode,
          );
        }
        removeSession(checkoutDraftKey);
        navigate("/confirm");
      }
      return;
    }

    const order: PlacedOrder = {
      id: orderId || generateOrderId(now),
      createdAt: now.toISOString(),
      count,
      total: finalTotal,
      payment: checkout.payment,
      orderType: checkout.orderType,
      items: [...items],
      customer: {
        ...checkout,
        email: email.trim() || undefined,
        reservationDateTime: formatDateTimeInZone(
          defaultedDate,
          defaultedTime,
          selectedTimeZone,
        ),
      },
      companyId: session.companyId,
      branchId: session.branchId,
      tableNumber: checkout.table || null,
      orderId,
      orderNo,
      customerId:
        signedInCustomer?.customerId ??
        guestCustomerId ??
        (resolvedCustomerId !== undefined
          ? resolvedCustomerId
          : returningCustomer?.customerId ||
            returningFromDevice?.customerId ||
            null),
      cartId: orderCartId,
    };

    writeLocal(ORDER_KEY, order);
    const orderWhatsAppMessage = buildOrderWhatsAppMessage({
      orderNo: order.orderNo || order.orderId || order.id,
      restaurantName: websiteConfig?.companyName || undefined,
      guestName: checkout.name || "Guest",
      mobile: checkout.phone,
      countryCode: checkout.countryCode,
      orderType: checkout.orderType,
      pickupTime: checkout.pickupTime,
      table: checkout.table || undefined,
      peopleCount: checkout.people || undefined,
      email: email.trim() || undefined,
      orderDateTime: order.createdAt,
      timeZone: restaurantTimeZone,
      items: order.items,
      total: order.total,
    });
    notifyWhatsApp(
      reservationWhatsAppMessage
        ? `${reservationWhatsAppMessage}\n\n${orderWhatsAppMessage}`
        : orderWhatsAppMessage,
      websiteConfig?.phone,
      websiteConfig?.countryCode,
    );
    playOrderNotificationSound("placed");

    if (checkout.table) {
      setTableNumber(checkout.table);
    }

    clearCart();
    refreshDeviceRecognition();

    if (isCombinedSubmit) {
      showToast("Reservation and order submitted successfully");
    }

    removeSession(checkoutDraftKey);
    navigate("/confirm");
  };

  const placeOrder = async (
    checkout: CheckoutInfo,
    resolvedCustomerId?: string | null,
  ) => {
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

    if (isGuestCheckout) {
      if (restrictedCartItem) {
        showToast(
          `${restrictedCartItem.name} is not allowed for ${orderType === "takeaway" ? "Takeaway" : "Home Delivery"}`,
        );
        return;
      }
      if (orderType === "home-delivery") {
        showToast(
          "Sign in to choose or save a delivery address for your order.",
        );
        return;
      }
      if (
        orderType === "dine-in" &&
        !selectedTableId &&
        !p.readParam("tableId") &&
        !session.tableId
      ) {
        showToast("Enter your table number");
        return;
      }
      if (orderType === "takeaway" && !websiteConfig?.address) {
        showToast(
          "The pickup location is not available. Please contact the restaurant.",
        );
        return;
      }

      placeOrder({
        guestType: "new",
        name: "Guest",
        countryCode,
        phone: "",
        table: orderType === "dine-in" ? table.trim() : "",
        orderType,
        payment: "cod",
        deviceId,
        pickupTime:
          orderType === "takeaway" ? pickupTime || undefined : undefined,
        deliveryCharge,
      });
      return;
    }

    if (
      p.isLiveSportsReservation &&
      reservationDate &&
      (reservationDate < reservationDateMin ||
        (reservationDateMax && reservationDate > reservationDateMax))
    ) {
      showToast("Choose a reservation date within the fixture dates");
      return;
    }

    if (guestType === "new" || p.isReservationCheckout) {
      if (!isValidDob(dob, today)) {
        showToast("Enter a valid date of birth before today");
        return;
      }
      if (!name || name.trim().length < 2) {
        showToast("Please enter your full name");
        return;
      }
      if (
        !p.isReservationCheckout &&
        !signedInCustomer?.customerId &&
        !isValidPhone(phone, countryCode, country)
      ) {
        showToast("Enter a valid mobile number");
        return;
      }
      if (!people) {
        showToast("Select number of guests");
        return;
      }
      if (restrictedCartItem) {
        showToast(
          `${restrictedCartItem.name} is not allowed for ${orderType === "takeaway" ? "Takeaway" : "Home Delivery"}`,
        );
        return;
      }
      if (!reservationDate || !reservationTime) {
        showToast(
          p.isReservationCheckout
            ? "Select the reservation date and time"
            : "Select the order date and time",
        );
        return;
      }
      if (
        (p.isReservationCheckout || orderType === "dine-in") &&
        !selectedTableId &&
        !p.readParam("tableId") &&
        !session.tableId
      ) {
        showToast("Enter your table number");
        return;
      }

      if (
        !p.isReservationCheckout &&
        !p.isCallWaiterRequest &&
        orderType === "takeaway" &&
        !websiteConfig?.address
      ) {
        showToast(
          "The pickup location is not available. Please contact the restaurant.",
        );
        return;
      }
      if (
        !p.isReservationCheckout &&
        !p.isCallWaiterRequest &&
        orderType === "home-delivery"
      ) {
        if (!deliveryAddress) {
          showToast("Select or add a delivery address");
          return;
        }
        if (
          !deliveryAddress.serverAddressId ||
          !isGuid(deliveryAddress.serverAddressId)
        ) {
          showToast(
            "Save this address against your profile before placing the delivery order",
          );
          return;
        }
        if (
          !deliveryPolicy.serviceableAreas ||
          deliveryPolicy.deliveryCharge == null
        ) {
          showToast("Home delivery is not configured for this restaurant yet");
          return;
        }
        if (
          !isAddressServiceable(
            deliveryAddress.area,
            deliveryAddress.emirate,
            deliveryPolicy.serviceableAreas,
          )
        ) {
          showToast("This address is outside the restaurant’s delivery areas");
          return;
        }
      }

      placeOrder({
        guestType: "new",
        name: name.trim(),
        countryCode,
        phone,
        people,
        table: orderType === "dine-in" ? table.trim() : "",
        dob: dob || undefined,
        orderType,
        payment: "cod",
        deviceId,
        pickupTime:
          orderType === "takeaway" ? pickupTime || undefined : undefined,
        deliveryAddress:
          orderType === "home-delivery"
            ? deliveryAddress || undefined
            : undefined,
        deliveryCharge,
      });

      return;
    }

    // Use the current form value even when a returning-customer record was preloaded.
    const resolvedPhone = phoneReturn.trim() || signedInCustomer?.mobile || "";
    const resolvedCountryCode = countryCode;

    if (
      !signedInCustomer?.customerId &&
      !isValidPhone(resolvedPhone, resolvedCountryCode, country)
    ) {
      const message =
        "Enter a valid mobile number to continue. Check or correct it below.";
      setLookupError(message);
      showToast(message);
      return;
    }

    if (!reservationDate || !reservationTime) {
      showToast(
        p.isReservationCheckout
          ? "Select the reservation date and time"
          : "Select the order date and time",
      );
      return;
    }

    if (restrictedCartItem) {
      showToast(
        `${restrictedCartItem.name} is not allowed for ${orderType === "takeaway" ? "Takeaway" : "Home Delivery"}`,
      );
      return;
    }

    if (
      (p.isReservationCheckout || orderType === "dine-in") &&
      !selectedTableId &&
      !p.readParam("tableId") &&
      !session.tableId
    ) {
      showToast("Enter your table number");
      return;
    }

    if (
      !p.isReservationCheckout &&
      !p.isCallWaiterRequest &&
      orderType === "takeaway" &&
      !websiteConfig?.address
    ) {
      showToast(
        "The pickup location is not available. Please contact the restaurant.",
      );
      return;
    }
    if (
      !p.isReservationCheckout &&
      !p.isCallWaiterRequest &&
      orderType === "home-delivery"
    ) {
      if (!deliveryAddress) {
        showToast("Select or add a delivery address");
        return;
      }
      if (
        !deliveryAddress.serverAddressId ||
        !isGuid(deliveryAddress.serverAddressId)
      ) {
        showToast(
          "Save this address to your profile, then select it again before placing the delivery order",
        );
        return;
      }
      if (
        !deliveryPolicy.serviceableAreas ||
        deliveryPolicy.deliveryCharge == null
      ) {
        showToast("Home delivery is not configured for this restaurant yet");
        return;
      }
      if (
        !isAddressServiceable(
          deliveryAddress.area,
          deliveryAddress.emirate,
          deliveryPolicy.serviceableAreas,
        )
      ) {
        showToast("This address is outside the restaurant’s delivery areas");
        return;
      }
    }

    if (!p.reservationCompanyId) {
      showToast("Session not ready yet — please wait a moment and try again");
      return;
    }

    if (p.isReservationCheckout) {
      const currentDateTime = getDateTimeInZone(selectedTimeZone);
      if (!reservationDate) setReservationDate(currentDateTime.date);
      if (!reservationTime) setReservationTime(currentDateTime.time);
      if (!people)
        setPeople(
          returningCustomer?.guestCount
            ? String(returningCustomer.guestCount)
            : "1",
        );
    }

    handleReturningGuestSubmit();
  };

  const handleReturningGuestSubmit = async () => {
    setIsLookingUpGuest(true);

    try {
      if (signedInCustomer?.customerId) {
        const signedInName = normalizeCustomerName(
          signedInCustomer.firstName,
          signedInCustomer.lastName,
          signedInCustomer.name,
        );
        await placeOrder(
          {
            guestType: "returning",
            name: signedInName || "Guest",
            countryCode,
            phone: returningPhone,
            people: people || undefined,
            table: orderType === "dine-in" ? tableReturn.trim() : "",
            dob: signedInCustomer.dob
              ? normalizeDob(signedInCustomer.dob)
              : undefined,
            orderType,
            payment: "cod",
            deviceId,
            pickupTime:
              orderType === "takeaway" ? pickupTime || undefined : undefined,
            deliveryAddress:
              orderType === "home-delivery"
                ? deliveryAddress || undefined
                : undefined,
            deliveryCharge,
          },
          signedInCustomer.customerId,
        );
        return;
      }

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
        const message =
          "No account found for this number. Check it or choose New Here.";
        setLookupError(message);
        showToast(message);
        return;
      }
      const signedInName = signedInCustomer
        ? normalizeCustomerName(
            signedInCustomer.firstName,
            signedInCustomer.lastName,
            signedInCustomer.name,
          )
        : "";
      await placeOrder(
        {
          guestType: "returning",
          name:
            signedInName ||
            normalizeCustomerName(customer.firstName, customer.lastName) ||
            "Guest",
          countryCode,
          phone: phoneReturn.trim(),
          people: p.isReservationCheckout
            ? people ||
              (customer.guestCount ? String(customer.guestCount) : undefined)
            : customer.guestCount
              ? String(customer.guestCount)
              : undefined,
          table: orderType === "dine-in" ? tableReturn.trim() : "",
          dob: customer.dob ? normalizeDob(customer.dob) : undefined,
          orderType,
          payment: "cod",
          deviceId,
          pickupTime:
            orderType === "takeaway" ? pickupTime || undefined : undefined,
          deliveryAddress:
            orderType === "home-delivery"
              ? deliveryAddress || undefined
              : undefined,
          deliveryCharge,
        },
        customer.customerId || null,
      );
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
  const isCustomerAuthRequired = isAuthOnly;
  const isCheckoutInitializing =
    (!isCartReady &&
      !isAuthOnly &&
      !p.isReservationCheckout &&
      !p.isCallWaiterRequest) ||
    (isCustomerAuthLoading && isAuthOnly);

  if (session.source === "qr" && diningSessionEnded) {
    return (
      <main className="page">
        <Header />
        <section className="payment-empty">
          <h1>Dining session ended</h1>
          <p>Scan the table QR code again to start a new session.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <Header />
      <MenuBack
        to={p.isReservationCheckout ? p.reservationReturnTo : "/cart"}
        label="Back"
      />

      <div className="checkout checkout--bg">
        <header className="checkout__intro">
          <p className="checkout__eyebrow">
            {p.isPrivateExperience ? "Private Events" : ""}
          </p>
          <h1 className="checkout__title">
            {p.isPrivateExperience ? "Private Experience Enquiry" : ""}
          </h1>
          {!isCustomerAuthRequired &&
            (p.isPrivateExperience || p.isCallWaiterRequest) && (
              <p className="checkout__hint">
                {p.isPrivateExperience
                  ? "Share your event details and our team can review your requirements."
                  : "Just a few details to send your Call Waiter request."}
              </p>
            )}
        </header>

        {!p.isPrivateExperience && (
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
        )}

        {isCheckoutInitializing ? (
          <p className="checkout__hint" role="status">
            Checking your account…
          </p>
        ) : isCustomerAuthRequired ? (
          <CustomerAuthPanel />
        ) : p.isPrivateExperience ? (
          <PrivateExperienceEnquiryForm
            customer={signedInCustomer}
            companyId={
              session.companyId ||
              websiteConfig?.companyId ||
              p.reservationCompanyId
            }
            branchId={
              session.branchId ||
              websiteConfig?.branchId ||
              p.reservationBranchId
            }
            companyName={
              websiteConfig?.siteName || websiteConfig?.companyName || undefined
            }
            companyPhone={websiteConfig?.phone}
            companyCountryCode={websiteConfig?.countryCode || undefined}
            eventTypeId={p.urlEventTypeId || p.reservationModuleId}
            defaultCountryCode={websiteConfig?.countryCode || p.urlCountryCode}
            today={today}
            initialEventType={
              p.urlBookingType || p.urlCategoryName || p.urlMomentName
            }
            initialPackageName={p.urlPackageName}
            initialBudget={p.urlPackageBudget}
            initialPackageDescription={p.urlPackageDescription}
          />
        ) : (
          <>
            {!signedInCustomer &&
              !isGuestCheckout &&
              !p.isReservationCheckout && (
                <GuestTypeToggle
                  guestType={guestType}
                  onChange={handleGuestTypeChange}
                />
              )}

            <form
              className="form-panel form-panel--checkout"
              onSubmit={handleSubmit}
              noValidate
            >
              {!p.isReservationCheckout && !p.isCallWaiterRequest && (
                <div className="form-group checkout-order-type">
                  <label className="form-label" htmlFor="checkout-order-type">
                    Order type
                  </label>
                  <select
                    id="checkout-order-type"
                    className="form-select form-select--full"
                    value={hasSelectedOrderType ? orderType : ""}
                    disabled={
                      orderTypesLoading ||
                      availableOrderTypeOptions.length === 0
                    }
                    onChange={(event) => {
                      const selectedOption = availableOrderTypeOptions.find(
                        (option) => option.value === event.target.value,
                      );
                      if (selectedOption) setOrderType(selectedOption.value);
                    }}
                  >
                    {availableOrderTypeOptions.length === 0 && (
                      <option value="">
                        {orderTypesLoading
                          ? "Loading order types…"
                          : "Order types unavailable"}
                      </option>
                    )}
                    {availableOrderTypeOptions.map((option) => (
                      <option key={option.id} value={option.value}>
                        {ORDER_TYPE_LABELS[option.value]}
                      </option>
                    ))}
                  </select>
                  {orderTypesError && (
                    <p className="checkout-inline-error" role="alert">
                      {orderTypesError}
                    </p>
                  )}
                </div>
              )}
              {isGuestCheckout ? (
                <>
                  {orderType === "dine-in" && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="guest-order-table">
                        Table Number
                      </label>
                      <select
                        id="guest-order-table"
                        className="form-select"
                        value={selectedTableId}
                        disabled={tablesLoading || qrTableSelected}
                        required={!qrTableSelected}
                        onChange={(event) =>
                          handleTableChange(event.target.value)
                        }
                      >
                        <option value="">
                          {tablesLoading ? "Loading tables…" : "Select a table"}
                        </option>
                        {selectedTableId &&
                          !tables.some(
                            (option) => option.id === selectedTableId,
                          ) && (
                            <option value={selectedTableId}>
                              {table || "Current table"}
                            </option>
                          )}
                        {tables.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name}
                            {option.code ? ` (${option.code})` : ""}
                          </option>
                        ))}
                      </select>
                      {qrTableSelected && (
                        <p className="form-help">
                          Table selected by QR cannot be changed.
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : guestType === "new" || p.isReservationCheckout ? (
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
                  showTableField={
                    p.isReservationCheckout || orderType === "dine-in"
                  }
                  tableRequired={
                    (p.isReservationCheckout || orderType === "dine-in") &&
                    !session.tableId &&
                    !p.checkoutParams.get("tableId")
                  }
                  hideCustomerMobile
                  hideOrderDateTime={!p.isReservationCheckout}
                />
              ) : (
                <ReturningGuestSummary
                  customerName={signedInCustomer?.name || ""}
                  country={country}
                  onCountryChange={handleCountryChange}
                  mobile={phoneReturn}
                  onMobileChange={(value) => {
                    phoneReturnEdited.current = true;
                    setPhoneReturn(value);
                    setLookupError(null);
                  }}
                  lookupError={lookupError}
                  onChangeNumber={() => {
                    phoneReturnEdited.current = true;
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
                  showTableField={
                    p.isReservationCheckout || orderType === "dine-in"
                  }
                  hideCustomerMobile={
                    Boolean(signedInCustomer?.customerId) ||
                    (!p.isReservationCheckout && isReturningPhoneValid)
                  }
                  hideOrderDateTime={!p.isReservationCheckout}
                  reservationDate={reservationDate}
                  today={today}
                  reservationDateMin={reservationDateMin}
                  reservationDateMax={reservationDateMax}
                  reservationTime={reservationTime}
                  onReservationDateChange={handleReservationDateChange}
                  onReservationTimeChange={handleReservationTimeChange}
                />
              )}

              {!p.isReservationCheckout &&
                !p.isCallWaiterRequest &&
                orderType === "takeaway" && (
                  <section
                    className="checkout-fulfillment"
                    aria-labelledby="pickup-location-heading"
                  >
                    <h2 id="pickup-location-heading">Restaurant pickup</h2>
                    <address>
                      {websiteConfig?.address ||
                        "Pickup location is not configured."}
                    </address>
                    <label className="form-label" htmlFor="pickup-time">
                      Pickup time (optional)
                    </label>
                    <input
                      id="pickup-time"
                      className="form-input"
                      type="time"
                      value={pickupTime}
                      onChange={(event) => setPickupTime(event.target.value)}
                    />
                  </section>
                )}

              {!p.isReservationCheckout &&
                !p.isCallWaiterRequest &&
                orderType === "home-delivery" && (
                  <section
                    className="checkout-fulfillment"
                    aria-labelledby="delivery-address-heading"
                  >
                    {signedInCustomer ? (
                      <>
                        <CustomerAddressBook
                          customerId={signedInCustomer.customerId}
                          heading="Delivery address"
                          headingId="delivery-address-heading"
                          onAddAddress={() =>
                            navigate("/profile", {
                              state: {
                                returnTo: `${location.pathname}${location.search}${location.hash}`,
                              },
                            })
                          }
                          value={deliveryAddress}
                          onChange={setDeliveryAddress}
                          required
                          serviceableAreas={deliveryPolicy.serviceableAreas}
                        />
                        {deliveryPolicy.deliveryCharge != null &&
                          deliveryServiceable && (
                            <p className="checkout-fulfillment__charge">
                              Delivery charge: {formatAED(deliveryCharge)}
                            </p>
                          )}
                        {deliveryPolicy.deliveryCharge != null && (
                          <p className="checkout-fulfillment__total">
                            Order total: {formatAED(finalTotal)}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <h2 id="delivery-address-heading">Delivery address</h2>
                        <p>
                          Sign in to choose or save a delivery address for your
                          order.
                        </p>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={signInForDelivery}
                        >
                          Sign in to add delivery address
                        </button>
                      </>
                    )}
                  </section>
                )}

              {!p.isReservationCheckout && !p.isCallWaiterRequest && (
                <div className="checkout-order-total" aria-live="polite">
                  <div
                    className="checkout-order-total__items"
                    role="list"
                    aria-label="Items in your order"
                  >
                    {items.map((item) => (
                      <div
                        className="checkout-order-total__item"
                        key={item.id}
                        role="listitem"
                      >
                        <div className="checkout-order-total__item-details">
                          <strong className="checkout-order-total__item-name">
                            {item.name}
                            {item.variant ? ` - ${item.variant} portion` : ""}
                          </strong>
                          <small className="checkout-order-total__item-meta">
                            {item.qty} × {formatAED(item.price)} each
                          </small>
                        </div>
                        <strong className="checkout-order-total__item-line-total">
                          {formatAED(item.price * item.qty)}
                        </strong>
                      </div>
                    ))}
                  </div>
                  {/* <span>Items ({count}) <strong>{formatAED(total)}</strong></span> */}
                  {orderType === "home-delivery" && deliveryCharge > 0 && (
                    <span>
                      Delivery <strong>{formatAED(deliveryCharge)}</strong>
                    </span>
                  )}
                  <span className="checkout-order-total__grand">
                    Total <strong>{formatAED(finalTotal)}</strong>
                  </span>
                </div>
              )}

              {orderError && (
                <p className="checkout-inline-error" role="alert">
                  {orderError}
                </p>
              )}
              <button
                type="submit"
                className="btn btn-primary btn-block btn-checkout"
                disabled={
                  isLookingUpGuest ||
                  isSubmitting ||
                  (!p.isReservationCheckout &&
                    !p.isCallWaiterRequest &&
                    (orderTypesLoading || !hasSelectedOrderType))
                }
              >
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
                <span>
                  Your details are safe with us and will only be used to
                  complete your dining experience.
                </span>
              </p>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
