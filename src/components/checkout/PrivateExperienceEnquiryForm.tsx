import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CountryCodeSelect } from "@/components/checkout/CountryCodeSelect";
import type { CustomerProfile } from "@/api/customerAuth.api";
import { getCountryCallingCode, type CountryCode } from "libphonenumber-js/max";
import { getCountryForCallingCode } from "@/utils/countryCallingCodes";
import { isValidPhone } from "@/utils/checkoutReservation";
import { URLS } from "@/config/urls";
import {
  buildPrivateExperienceWhatsAppMessage,
  notifyWhatsApp,
} from "@/utils/whatsapp";
import {
  BudgetOption,
  EventTypeOption,
  fetchPrivateExperienceOptions,
  getPrivateExperienceErrorMessage,
  submitPrivateExperienceBooking,
  type PrivateExperienceOption,
  type PrivateExperienceOptions,
} from "@/api/privateExperience.api";
import {
  fetchBudgetDropdown,
  fetchDropdown,
} from "@/api/publicMasterLookup.api";
import { STORAGE_KEY } from "@/context/CustomerAuthContext";

interface Props {
  customer: CustomerProfile | null;
  companyId: string;
  branchId: string;
  companyName?: string;
  companyPhone?: string | null;
  companyCountryCode?: string | null;
  eventTypeId: string;
  defaultCountryCode: string;
  today: string;
  initialEventType?: string;
  initialPackageName?: string;
  initialBudget?: string;
  initialPackageDescription?: string;
}

function findBudgetOptionId(
  options: PrivateExperienceOption[] | undefined,
  requestedBudget: string,
): string {
  const requested = requestedBudget.trim();
  if (!requested || !options?.length) return "";

  const exact = options.find(
    (option) =>
      option.id === requested ||
      normalizeBudget(option.name) === normalizeBudget(requested),
  );
  if (exact) return exact.id;

  const requestedAmounts =
    requested
      .replace(/,/g, "")
      .match(/\d+(?:\.\d+)?/g)
      ?.map(Number) || [];
  if (!requestedAmounts.length) return "";

  const matches = options.filter((option) => {
    const optionAmounts =
      option.name
        .replace(/,/g, "")
        .match(/\d+(?:\.\d+)?/g)
        ?.map(Number) || [];
    if (requestedAmounts.length === 2) {
      return (
        optionAmounts.length === 2 &&
        requestedAmounts[0] === optionAmounts[0] &&
        requestedAmounts[1] === optionAmounts[1]
      );
    }

    const amount = requestedAmounts[0];
    if (optionAmounts.length === 2) {
      return amount >= optionAmounts[0] && amount <= optionAmounts[1];
    }
    if (optionAmounts.length !== 1) return false;

    const label = option.name.toLowerCase();
    if (/\b(below|under|up to|less than|maximum|max)\b/.test(label)) {
      return amount <= optionAmounts[0];
    }
    if (
      /\b(over|above|more than|minimum|min)\b/.test(label) ||
      label.includes("+")
    ) {
      return amount >= optionAmounts[0];
    }
    return amount === optionAmounts[0];
  });

  return matches.length === 1 ? matches[0].id : "";
}

function normalizeBudget(value: string): string {
  return value
    .toLowerCase()
    .replace(/,/g, "")
    .replace(/\b(aed|dhs?|dirhams?)\b/g, "")
    .replace(/[–—]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function readStoredProfile(key: string): CustomerProfile | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw)?.profile ?? null) : null;
  } catch {
    return null;
  }
}
export function PrivateExperienceEnquiryForm({
  customer,
  companyId,
  branchId,
  companyName,
  companyPhone,
  companyCountryCode,
  eventTypeId,
  defaultCountryCode,
  today,
  initialEventType = "",
  initialPackageName = "",
  initialBudget = "",
  initialPackageDescription = "",
}: Props) {
  const customerName =
    customer?.name ||
    [customer?.firstName, customer?.lastName].filter(Boolean).join(" ");

  const [name, setName] = useState(customerName);
  const [country, setCountry] = useState<CountryCode>(() =>
    getCountryForCallingCode(
      customer?.countryCode || defaultCountryCode || "+971",
    ),
  );
  const [mobile, setMobile] = useState(customer?.mobile || "");
  const [email, setEmail] = useState(customer?.email || "");
  const [options, setOptions] = useState<PrivateExperienceOptions | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState("");
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [locationTypeId, setLocationTypeId] = useState("");
  const [eventAddress, setEventAddress] = useState("");
  const [mapsUrl, setMapsUrl] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [guestCount, setGuestCount] = useState("");
  const [services, setServices] = useState<string[]>([]);
  const [budgetId, setBudgetId] = useState("");
  // const [packageName, setPackageName] = useState(initialPackageName);
  const [additionalRequirements, setAdditionalRequirements] = useState("");
  const [contactMethodId, setContactMethodId] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [enquiryNo, setEnquiryNo] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [eventTypes, setEventTypes] = useState<EventTypeOption[]>([]);
  const [selectedEventTypeId, setSelectedEventTypeId] = useState(eventTypeId);
  const [loadingEventTypes, setLoadingEventTypes] = useState(true);
  const [eventTypesError, setEventTypesError] = useState("");
  const [budgets, setBudgets] = useState<BudgetOption[]>([]);
  const [loadingBudgets, setLoadingBudgets] = useState(false);
  const [budgetsError, setBudgetsError] = useState("");
  const countryCode = `+${getCountryCallingCode(country)}`;

  const successRef = useRef<HTMLElement>(null);
  const appliedInitialBudgetRef = useRef("");
  const phoneEditedRef = useRef(false);

  const initialBudgetOptionId = findBudgetOptionId(
    options?.budgets,
    initialBudget,
  );
  const selectedBudgetId =
    budgetId ||
    (appliedInitialBudgetRef.current !== initialBudget
      ? initialBudgetOptionId
      : "");
  const whatsappCountryCode =
    companyCountryCode || defaultCountryCode || "+971";
  const fallbackWhatsAppPhone = new URL(URLS.contact.whatsapp).pathname.replace(
    /\D/g,
    "",
  );
  const contactPhone = companyPhone || fallbackWhatsAppPhone;
  const contactPhoneDigits = contactPhone.replace(/\D/g, "");
  const contactCountryDigits = whatsappCountryCode.replace(/\D/g, "");
  const internationalContactPhone = contactPhone.trim().startsWith("+")
    ? `+${contactPhoneDigits}`
    : contactCountryDigits &&
        contactPhoneDigits.startsWith(contactCountryDigits)
      ? `+${contactPhoneDigits}`
      : `+${contactCountryDigits}${contactPhoneDigits.replace(/^0/, "")}`;

  const selectedLocationType = options?.locationTypes?.find(
    (item) => item.id === locationTypeId,
  );
  const isRestaurantLocation =
    selectedLocationType?.name.toLowerCase().includes("restaurant") ?? false;
  const packageName =
    budgets.find((item) => item.id === budgetId)?.packageName ?? "";

  const buildEnquiryMessage = (referenceNo?: string | null) =>
    buildPrivateExperienceWhatsAppMessage({
      enquiryNo: referenceNo,
      restaurantName: companyName,
      guestName: name,
      mobile,
      countryCode,
      email: email.trim() || undefined,
      eventType: initialEventType || undefined,
      packageName: packageName.trim() || undefined,
      eventDate,
      startTime,
      endTime: endTime || undefined,
      guestCount,
      locationType: options?.locationTypes.find(
        (option) => option.id === locationTypeId,
      )?.name,
      eventAddress: eventAddress.trim(),
      mapsUrl: mapsUrl.trim() || undefined,
      services: services
        .map(
          (serviceId) =>
            options?.services.find((option) => option.id === serviceId)?.name,
        )
        .filter((service): service is string => Boolean(service)),
      budget: options?.budgets.find((option) => option.id === selectedBudgetId)
        ?.name,
      contactMethod: options?.contactMethods.find(
        (option) => option.id === contactMethodId,
      )?.name,
      additionalRequirements: [
        packageName.trim() ? `Package: ${packageName.trim()}` : "",
        additionalRequirements.trim(),
      ],
    });

  useEffect(() => {
    if (submitted) {
      successRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [submitted]);


  useEffect(() => {
    const profile =
      customer ?? readStoredProfile(`${STORAGE_KEY}:${companyId || "pending"}`);
    if (!profile) return;

    const fullName =
      profile.name ||
      [profile.firstName, profile.lastName].filter(Boolean).join(" ");

    if (fullName) setName((current) => current || fullName);
    if (profile.email) setEmail((current) => current || profile.email || "");

    if (profile.mobile && !phoneEditedRef.current) {
      setMobile(profile.mobile);
      if (profile.countryCode) {
        setCountry(getCountryForCallingCode(profile.countryCode));
      }
    }
  }, [customer, companyId]);

  useEffect(() => {
    if (!companyId || !branchId) {
      setOptions(null);
      setOptionsError(
        "Restaurant details are not available. Please reload and try again.",
      );
      setLoadingOptions(false);
      return;
    }

    const controller = new AbortController();
    setOptions(null);
    setLocationTypeId("");
    setServices([]);
    setBudgetId("");
    appliedInitialBudgetRef.current = "";
    setContactMethodId("");
    setLoadingOptions(true);
    setOptionsError("");
    fetchPrivateExperienceOptions(companyId, branchId, controller.signal)
      .then((loadedOptions) => {
        if (!controller.signal.aborted) setOptions(loadedOptions);
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load private experience options", loadError);
        setOptions(null);
        setOptionsError(getPrivateExperienceErrorMessage(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingOptions(false);
      });

    return () => controller.abort();
  }, [branchId, companyId, optionsRetry]);

  useEffect(() => {
    setEventTypes([]);
    setEventTypesError("");

    if (!branchId) {
      setLoadingEventTypes(false);
      return;
    }

    let cancelled = false;
    setLoadingEventTypes(true);

    fetchDropdown("BOOKING_EVENT_TYPE", branchId)
      .then((response: unknown) => {
        if (cancelled) return;
        const list = Array.isArray(response)
          ? response
          : (response as { data?: unknown } | null)?.data;
        setEventTypes(Array.isArray(list) ? (list as EventTypeOption[]) : []);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        console.error("Could not load event types", loadError);
        setEventTypesError("Could not load event types. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setLoadingEventTypes(false);
      });

    return () => {
      cancelled = true;
    };
  }, [branchId, optionsRetry]);

  // Preselect the budget passed in via props once the options have loaded
  useEffect(() => {
    if (!options) {
      appliedInitialBudgetRef.current = "";
      return;
    }
    if (!initialBudget || appliedInitialBudgetRef.current === initialBudget)
      return;
    appliedInitialBudgetRef.current = initialBudget;
    if (initialBudgetOptionId) setBudgetId(initialBudgetOptionId);
  }, [initialBudget, initialBudgetOptionId, options]);

  // Preselect from the props once the list is available
  useEffect(() => {
    const wantedName = initialEventType.trim().toLowerCase();
    const match =
      eventTypes.find((type) => type.id === eventTypeId) ??
      eventTypes.find((type) => type.name.toLowerCase() === wantedName);
    setSelectedEventTypeId(match?.id ?? "");
  }, [eventTypes, eventTypeId, initialEventType]);

  useEffect(() => {
    setBudgets([]);
    setBudgetId("");
    setBudgetsError("");

    if (!selectedEventTypeId || !branchId) {
      setLoadingBudgets(false);
      return;
    }

    let cancelled = false;
    setLoadingBudgets(true);

    fetchBudgetDropdown(selectedEventTypeId, branchId)
      .then((response) => {
        if (cancelled) return;
        const list = response as unknown as BudgetOption[];
        setBudgets(list);

        // Package name autofill
        const wanted = initialPackageName.trim().toLowerCase();
        const match = list.find(
          (item) => item.packageName.trim().toLowerCase() === wanted,
        );
        setBudgetId(match?.id ?? "");
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        console.error("Could not load budgets", loadError);
        setBudgetsError("Could not load budget options. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setLoadingBudgets(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedEventTypeId, branchId, optionsRetry, initialPackageName]);

  // useEffect(() => {
  //   if (initialPackageName) setPackageName(initialPackageName);
  // }, [initialPackageName]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!options) {
      setError(
        optionsError ||
          "Event options are not available. Please try again later.",
      );
      return;
    }
    if (!isValidPhone(mobile, countryCode, country)) {
      setError("Enter a valid mobile number with its country code.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitPrivateExperienceBooking({
        companyId,
        branchId,
        eventTypeId: selectedEventTypeId,
        customerName: name.trim(),
        countryCode,
        mobile: mobile.replace(/\D/g, ""),
        email: email.trim(),
        locationTypeId,
        eventAddress: eventAddress.trim(),
        googleMapsUrl: mapsUrl.trim() || null,
        eventDate,
        startTime: `${startTime}:00`,
        endTime: endTime ? `${endTime}:00` : null,
        guestCount: Number(guestCount),
        serviceIds: services,
        budgetId: budgetId || null,
        additionalRequirements: [
          packageName.trim() ? `Package: ${packageName.trim()}` : "",
          additionalRequirements.trim(),
        ]
          .filter(Boolean)
          .join("\n"),
        contactMethodId,
        termsAccepted: true,
      });
      setEnquiryNo(result.enquiryNo || "");
      setNotice(
        "We have received your private experience request. Our team will review it and contact you shortly.",
      );
      notifyWhatsApp(
        buildEnquiryMessage(result.enquiryNo),
        contactPhone,
        whatsappCountryCode,
      );
      setSubmitted(true);
    } catch (submitError: unknown) {
      console.error("Could not submit private experience booking", submitError);
      setError(getPrivateExperienceErrorMessage(submitError));
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleService = (serviceId: string) => {
    setServices((selected) =>
      selected.includes(serviceId)
        ? selected.filter((item) => item !== serviceId)
        : [...selected, serviceId],
    );
  };

  if (submitted) {
    return (
      <section
        ref={successRef}
        className="private-experience-success"
        role="status"
        aria-labelledby="private-experience-success-title"
      >
        <span className="private-experience-success__icon" aria-hidden="true">
          <svg viewBox="0 0 32 32" fill="none">
            <path d="m8 16.5 5.2 5.2L24.5 10" />
          </svg>
        </span>
        <p className="private-experience-success__eyebrow">Enquiry received</p>
        <h2 id="private-experience-success-title">
          Thank you{name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ""}!
        </h2>
        <p className="private-experience-success__lead">
          {notice ||
            "Our events team has received your private experience request."}
        </p>

        <div className="private-experience-success__details">
          <div>
            <span>Request status</span>
            <strong>
              <i aria-hidden="true" />
              Submitted
            </strong>
          </div>
          <div>
            <span>Enquiry No.</span>
            <strong className="private-experience-success__reference">
              {enquiryNo || "Not returned by the booking system"}
            </strong>
          </div>
        </div>

        <div className="private-experience-success__contact">
          <div className="private-experience-success__contact-copy">
            <span>Contact the restaurant</span>
            <a href={`tel:${internationalContactPhone}`}>
              {internationalContactPhone}
            </a>
          </div>
          <button
            type="button"
            className="btn btn-outline private-experience-success__whatsapp"
            onClick={() =>
              notifyWhatsApp(
                buildEnquiryMessage(enquiryNo),
                contactPhone,
                whatsappCountryCode,
              )
            }
          >
            View enquiry on WhatsApp
          </button>
        </div>

        <div className="private-experience-success__next">
          <span>What happens next</span>
          <p>
            Our team will review your requirements and contact you to discuss
            availability and details.
          </p>
        </div>
        <p className="private-experience-success__note">
          This enquiry is not a confirmed booking. Your event is subject to
          availability and management approval.
        </p>
        <Link
          to="/categories"
          className="btn btn-primary private-experience-success__link"
        >
          Explore the menu
        </Link>
      </section>
    );
  }

  return (
    <form
      className="form-panel private-experience-form"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <p className="checkout__hint private-experience-form__intro">
        Share your event requirements. This is an enquiry, not a confirmed
        booking.
      </p>

      {loadingOptions && (
        <p className="form-help" role="status">
          Loading event options…
        </p>
      )}
      {optionsError && (
        <p className="checkout-inline-error" role="alert">
          {optionsError}
        </p>
      )}
      {optionsError && (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => setOptionsRetry((attempt) => attempt + 1)}
        >
          Retry loading options
        </button>
      )}

      <div className="private-experience-fields">
        <div className="form-group">
          <label className="form-label" htmlFor="private-customer-name">
            Customer name *
          </label>
          <input
            id="private-customer-name"
            className="form-input"
            autoComplete="name"
            placeholder="Enter your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="private-customer-mobile">
            Mobile number *
          </label>
          <div className="field-input field-input--phone">
            <CountryCodeSelect
              country={country}
              onChange={(value) => {
                phoneEditedRef.current = true;
                setCountry(value);
              }}
            />{" "}
            <input
              id="private-customer-mobile"
              className="form-input"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="Enter your mobile number"
              value={mobile}
              onChange={(event) => {
                phoneEditedRef.current = true;
                setMobile(event.target.value.replace(/\D/g, ""));
              }}
              maxLength={15}
              required
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="private-customer-email">
            Email address
          </label>
          <input
            id="private-customer-email"
            className="form-input"
            type="email"
            autoComplete="email"
            placeholder="Enter your email address"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        {/* <div className="form-group">
          <label className="form-label" htmlFor="private-event-type">
            Event type *
          </label>
          <select
            id="private-event-type"
            className="form-select"
            value={eventTypeId}
            disabled={!eventTypeId}
            onChange={() => undefined}
            required
          >
            {!eventTypeId && <option value="">Select event type</option>}
            {eventTypeId && (
              <option value={eventTypeId}>
                {initialEventType || "Selected event type"}
              </option>
            )}
          </select>
        </div> */}
        <div className="form-group">
          <label className="form-label" htmlFor="private-event-type">
            Event type *
          </label>
          <select
            id="private-event-type"
            className="form-select"
            value={selectedEventTypeId}
            onChange={(event) => setSelectedEventTypeId(event.target.value)}
            disabled={loadingEventTypes || eventTypes.length === 0}
            required
          >
            <option value="">
              {loadingEventTypes ? "Loading event types…" : "Select event type"}
            </option>
            {eventTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
          {eventTypesError && (
            <p className="checkout-inline-error" role="alert">
              {eventTypesError}
            </p>
          )}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="private-location-type">
            Event location type *
          </label>
          <select
            id="private-location-type"
            className="form-select"
            value={locationTypeId}
            onChange={(event) => setLocationTypeId(event.target.value)}
            disabled={loadingOptions || !options}
            required
          >
            <option value="">Select location type</option>
            {(options?.locationTypes || []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </div>
        {!isRestaurantLocation && (
          <div className="form-group private-experience-fields__full">
            <label className="form-label" htmlFor="private-event-address">
              Event address *
            </label>
            <textarea
              id="private-event-address"
              className="form-input private-experience-form__textarea"
              value={eventAddress}
              onChange={(event) => setEventAddress(event.target.value)}
              required={isRestaurantLocation}
            />
          </div>
        )}
        {!isRestaurantLocation && (
          <div className="form-group private-experience-fields__full">
            <label className="form-label" htmlFor="private-maps-url">
              Google Maps location
            </label>
            <input
              id="private-maps-url"
              className="form-input"
              type="url"
              inputMode="url"
              placeholder="https://maps.google.com/..."
              value={mapsUrl}
              onChange={(event) => setMapsUrl(event.target.value)}
            />
          </div>
        )}

        <div className="form-group">
          <label className="form-label" htmlFor="private-event-date">
            Event date *
          </label>
          <input
            id="private-event-date"
            className="form-input"
            type="date"
            min={today}
            value={eventDate}
            placeholder="DD/MM/YYYY"
            onChange={(event) => setEventDate(event.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="private-start-time">
            Event start time *
          </label>
          <input
            id="private-start-time"
            className="form-input"
            type="time"
            value={startTime}
            placeholder="HH:MM"
            onChange={(event) => setStartTime(event.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="private-end-time">
            Event end time
          </label>
          <input
            id="private-end-time"
            className="form-input"
            type="time"
            value={endTime}
            placeholder="HH:MM"
            onChange={(event) => setEndTime(event.target.value)}
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="private-guest-count">
            Number of guests *
          </label>
          <input
            id="private-guest-count"
            className="form-input"
            type="number"
            min="1"
            step="1"
            value={guestCount}
            placeholder="0"
            onChange={(event) => setGuestCount(event.target.value)}
            required
          />
        </div>

        {/* <div className="form-group">
          <label className="form-label" htmlFor="private-budget">
            Estimated budget
          </label>
          <select
            id="private-budget"
            className="form-select"
            value={selectedBudgetId}
            onChange={(event) => setBudgetId(event.target.value)}
            disabled={loadingOptions || !options}
          >
            <option value="">Select budget</option>
            {(options?.budgets || []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </div> */}
        <div className="form-group">
          <label className="form-label" htmlFor="private-budget">
            Estimated budget
          </label>
          <select
            id="private-budget"
            className="form-select"
            value={budgetId}
            onChange={(event) => setBudgetId(event.target.value)}
            disabled={
              !selectedEventTypeId || loadingBudgets || budgets.length === 0
            }
          >
            <option value="">
              {!selectedEventTypeId
                ? "Select event type first"
                : loadingBudgets
                  ? "Loading budgets…"
                  : budgets.length === 0
                    ? "No budgets available"
                    : "Select budget"}
            </option>
            {budgets.map((budget) => (
              <option key={budget.id} value={budget.id}>
                {budget.budgetLabel}
              </option>
            ))}
          </select>
          {budgetsError && (
            <p className="checkout-inline-error" role="alert">
              {budgetsError}
            </p>
          )}
        </div>
        {/* <div className="form-group">
          <label className="form-label" htmlFor="private-package-name">
            Package name
          </label>
          <input
            id="private-package-name"
            className="form-input"
            value={packageName}
            placeholder="Enter the name of the package you are interested in"
            onChange={(event) => setPackageName(event.target.value)}
          />
        </div> */}

        <div className="form-group">
          <label className="form-label" htmlFor="private-package-name">
            Package name
          </label>
          <select
            id="private-package-name"
            className="form-select"
            value={budgetId}
            onChange={(event) => setBudgetId(event.target.value)}
            disabled={
              !selectedEventTypeId || loadingBudgets || budgets.length === 0
            }
          >
            <option value="">
              {!selectedEventTypeId
                ? "Select event type first"
                : loadingBudgets
                  ? "Loading packages…"
                  : budgets.length === 0
                    ? "No packages available"
                    : "Select package"}
            </option>
            {budgets.map((item) => (
              <option key={item.id} value={item.id}>
                {item.packageName}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group private-experience-fields__full">
          <label
            className="form-label"
            htmlFor="private-additional-requirements"
          >
            Additional requirements
          </label>
          <textarea
            id="private-additional-requirements"
            className="form-input private-experience-form__textarea"
            placeholder="Please share any special requirements or additional information about your event."
            value={additionalRequirements}
            onChange={(event) => setAdditionalRequirements(event.target.value)}
          />
        </div>
      </div>

      <fieldset className="private-experience-options">
        <legend className="form-label">Services required</legend>
        <div className="private-experience-options__grid">
          {(options?.services || []).map((service) => (
            <label className="private-experience-option" key={service.id}>
              <input
                type="checkbox"
                checked={services.includes(service.id)}
                onChange={() => toggleService(service.id)}
                disabled={loadingOptions || !options}
              />
              <span>{service.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="private-experience-options">
        <legend className="form-label">Preferred contact method *</legend>
        <div className="private-experience-options__grid private-experience-options__grid--contact">
          {(options?.contactMethods || []).map((method) => (
            <label className="private-experience-option" key={method.id}>
              <input
                type="radio"
                name="private-contact-method"
                value={method.id}
                placeholder="Select contact method"
                checked={contactMethodId === method.id}
                onChange={(event) => setContactMethodId(event.target.value)}
                disabled={loadingOptions || !options}
                required
              />
              <span>{method.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="private-experience-terms">
        <input
          type="checkbox"
          checked={termsAccepted}
          onChange={(event) => setTermsAccepted(event.target.checked)}
          required
          placeholder="You must accept the terms and conditions to submit this enquiry"
        />
        <span>
          I understand that this is an enquiry and not a confirmed booking. All
          services are subject to availability, applicable laws and management
          approval.
        </span>
      </label>

      {error && (
        <p className="checkout-inline-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="private-experience-form__notice" role="status">
          {notice}
        </p>
      )}

      <button
        type="submit"
        className="btn btn-primary btn-block btn-checkout"
        disabled={isSubmitting || loadingOptions || !options}
      >
        {isSubmitting ? "Submitting…" : "Submit Enquiry"}
      </button>
    </form>
  );
}
