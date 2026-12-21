import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { BackLink } from "@/components/layout/MenuBack";
import { fetchTables, type TableOption } from "@/api/table.api";
import {
  createWaiterRequest,
  fetchWaiterTypes,
  type WaiterRequestType,
} from "@/api/waiter.api";
import { useSession } from "@/context/SessionContext";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { writeLocal } from "@/utils/storage";
import { useToast } from "@/context/ToastContext";
import { NavIcon, NAV_ICONS } from "@/components/ui/Icon";

type LoadStatus = "loading" | "succeeded" | "failed";

function readErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

function getServiceIcon(name: string): string {
  const key = name.toLowerCase();
  if (/manager/.test(key)) return "manager";
  if (/power/.test(key)) return "power";
  if (/charger|mobile/.test(key)) return "charger";
  if (/water/.test(key)) return "water";
  if (/tissue|napkin/.test(key)) return "napkins";
  if (/cutlery/.test(key)) return "cutlery";
  if (/clean/.test(key)) return "clean";
  if (/ac|air|adjust/.test(key)) return "ac";
  if (/wi[- ]?fi/.test(key)) return "wifi";
  if (/bill/.test(key)) return "bill";
  if (/takeaway|takeaways/.test(key)) return "takeaway";
  if (/delivery/.test(key)) return "delivery";
  if (/other/.test(key)) return "other";
  return "waiter";
}

function normalizeTableLabel(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^table/, "");
}

export function CallWaiterPage() {
  const { session, websiteConfig, deviceId, setTableNumber } = useSession();
  const { customer: signedInCustomer } = useCustomerAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const companyId = session.companyId || websiteConfig?.companyId || "";
  const branchId = session.branchId || websiteConfig?.branchId || "";
  const [tables, setTables] = useState<TableOption[]>([]);
  const [tablesStatus, setTablesStatus] = useState<LoadStatus>("loading");
  const [tablesError, setTablesError] = useState("");
  const [tablesRetry, setTablesRetry] = useState(0);
  const [selectedTableId, setSelectedTableId] = useState(session.tableId || "");
  const [types, setTypes] = useState<WaiterRequestType[]>([]);
  const [typesStatus, setTypesStatus] = useState<LoadStatus>("loading");
  const [typesError, setTypesError] = useState("");
  const [typesRetry, setTypesRetry] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!branchId) {
      setTables([]);
      setTablesStatus("failed");
      setTablesError("Branch details are missing. Please reopen this page from your table QR code.");
      return;
    }

    let cancelled = false;
    setTablesStatus("loading");
    setTablesError("");

    fetchTables(branchId)
      .then((result) => {
        if (!cancelled) {
          setTables(result);
          setTablesStatus("succeeded");
        }
      })
      .catch((error: unknown) => {
        console.error("Could not load tables for waiter request", error);
        if (!cancelled) {
          setTables([]);
          setTablesError(readErrorMessage(error, "Unable to load tables. Please try again."));
          setTablesStatus("failed");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [branchId, tablesRetry]);

  useEffect(() => {
    if (session.tableId) {
      setSelectedTableId(session.tableId);
      return;
    }
    if (!session.tableNumber && !session.tableName) {
      setSelectedTableId("");
      return;
    }
    if (tables.length === 0) return;

    const wanted = normalizeTableLabel(session.tableNumber || session.tableName || "");
    const match = tables.find((table) =>
      [table.name, table.code].some((value) => value && normalizeTableLabel(value) === wanted)
    );
    if (match) setSelectedTableId(match.id);
  }, [session.tableId, session.tableName, session.tableNumber, tables]);

  useEffect(() => {
    if (!companyId || !branchId) {
      setTypes([]);
      setTypesStatus("failed");
      setTypesError("Venue details are missing. Please reopen this page from your table QR code.");
      return;
    }

    const controller = new AbortController();
    setTypesStatus("loading");
    setTypesError("");

    fetchWaiterTypes(companyId, branchId, controller.signal)
      .then((items) => {
        setTypes(items);
        setTypesStatus("succeeded");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load waiter request types", error);
        setTypesError(readErrorMessage(error, "Unable to load request types. Please try again."));
        setTypesStatus("failed");
      });

    return () => controller.abort();
  }, [branchId, companyId, typesRetry]);

  const clearFeedback = () => {
    setSubmitError("");
  };

  const toggleRequestType = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    );
    clearFeedback();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTableId) {
      setSubmitError("Please select your table number.");
      return;
    }
    if (selectedIds.length === 0) {
      setSubmitError("Please select at least one reason.");
      return;
    }
    if (!companyId || !branchId) {
      setSubmitError("Venue details are missing. Please reopen this page from your table QR code.");
      return;
    }
    const selectedRequestTypes = types.filter((type) => selectedIds.includes(type.id));
    if (selectedRequestTypes.length === 0) {
      setSubmitError("Please select an available service request.");
      return;
    }
    const selectedReasons = selectedRequestTypes.map((type) => type.name);
    const selectedTable = tables.find((table) => table.id === selectedTableId);
    const reservationDetails = {
      id: "call-waiter",
      name: "Call Waiter",
      reasons: selectedReasons.join(", "),
      note: note.trim(),
    };
    setSubmitError("");
    setIsSubmitting(true);

    try {
      const customerName = signedInCustomer?.name?.trim() || "Guest";
      const countryCode = signedInCustomer?.countryCode || websiteConfig?.countryCode || "+971";
      const customerMobile = signedInCustomer?.mobile?.trim() || "";
      await createWaiterRequest({
        companyId,
        branchId,
        tableId: selectedTableId,
        requestTypeIds: selectedRequestTypes.map((type) => type.id),
        note: note.trim(),
      });

      writeLocal("ff_last_reservation_v1", {
        reservationNo: null,
        moduleName: "Call Waiter",
        tableName: selectedTable?.name || session.tableNumber || null,
        createdAt: new Date().toISOString(),
        reservationTitle: "Call Waiter",
        reservationCategory: "CALL_WAITER",
        returnTo: "/categories",
        reservationDateTime: new Date().toISOString(),
        guestName: customerName,
        countryCode,
        mobile: customerMobile,
        deviceId: deviceId || "",
        extraDetails: reservationDetails,
      });
      writeLocal("ff_last_order_v1", null);
      showToast("Service request submitted successfully");
      navigate("/confirm", { replace: true });
    } catch (error) {
      console.error("Could not submit service request", error);
      const message = error instanceof Error && error.message.trim()
        ? error.message
        : "Could not submit your request. Please try again.";
      setSubmitError(message);
      showToast(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const siteName = websiteConfig?.siteName || websiteConfig?.companyName || "The Desire Sheesha Lounge";
  const selectedTable = tables.find((table) => table.id === selectedTableId);

  return (
    <main className="page call-waiter-page">
      <Header />

      <section className="call-waiter-content">
        <BackLink
          to={`/categories${location.search}`}
          className="call-waiter-back"
        >
          <span aria-hidden="true">‹</span> Back
        </BackLink>
        <header className="call-waiter-intro">
          <p className="checkout__eyebrow">Assistance</p>
          <h1 className="checkout__title">Call Waiter</h1>
          <p>Select the services you need and your table number, then submit your request.</p>
        </header>

        <form className="form-panel call-waiter-form" onSubmit={handleSubmit}>
          <h2>How can {siteName} help?</h2>

          <div className="form-group">
            <label className="form-label" htmlFor="waiter-table-number">Table Number</label>
            <select
              id="waiter-table-number"
              className="form-select"
              value={selectedTableId}
              onChange={(event) => {
                const tableId = event.target.value;
                const selected = tables.find((table) => table.id === tableId);
                setSelectedTableId(tableId);
                setTableNumber(selected?.name || "", selected?.id || "");
                clearFeedback();
              }}
              disabled={tablesStatus === "loading"}
              required
            >
              <option value="">
                {tablesStatus === "loading" ? "Loading tables…" : "Select your table"}
              </option>
              {selectedTableId && !tables.some((table) => table.id === selectedTableId) && (
                <option value={selectedTableId}>{session.tableNumber || "Current table"}</option>
              )}
              {tables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.name}{table.code ? ` (${table.code})` : ""}
                </option>
              ))}
            </select>
            {tablesStatus === "failed" && (
              <div className="call-waiter-inline-error" role="alert">
                <span>{tablesError}</span>
                <button type="button" className="call-waiter-retry" onClick={() => setTablesRetry((value) => value + 1)}>
                  Try again
                </button>
              </div>
            )}
            {tablesStatus === "succeeded" && tables.length === 0 && (
              <p className="call-waiter-inline-error" role="alert">No tables are available for this branch.</p>
            )}
          </div>

          <fieldset className="call-waiter-reasons">
            <legend className="form-label">Select one or more services</legend>
            {typesStatus === "loading" && <p role="status">Loading request types…</p>}
            {typesStatus === "failed" && (
              <div className="call-waiter-inline-error" role="alert">
                <span>{typesError}</span>
                <button type="button" className="call-waiter-retry" onClick={() => setTypesRetry((value) => value + 1)}>
                  Try again
                </button>
              </div>
            )}
            {typesStatus === "succeeded" && types.length === 0 && (
              <p className="call-waiter-inline-error" role="alert">No service options are available right now.</p>
            )}
            {typesStatus === "succeeded" && (
              <div className="call-waiter-reason-grid">
                {types.map((type) => {
                  const selected = selectedIds.includes(type.id);
                  return (
                    <button
                      type="button"
                      className={`call-waiter-reason${selected ? " is-selected" : ""}`}
                      key={type.id}
                      aria-pressed={selected}
                      onClick={() => toggleRequestType(type.id)}
                    >
                      <span className={`call-waiter-reason__icon call-waiter-reason__icon--${getServiceIcon(type.name)}`} aria-hidden="true">
                        <NavIcon name={getServiceIcon(type.name) as keyof typeof NAV_ICONS} />
                      </span>
                      <span className="call-waiter-reason__copy">
                        <strong>{type.name}</strong>
                        {type.description && <small>{type.description}</small>}
                      </span>
                      <span className="call-waiter-reason__check" aria-hidden="true">{selected ? "✓" : ""}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div className="form-group">
            <label className="form-label" htmlFor="waiter-note">
              Additional Note <span className="call-waiter-optional">(optional)</span>
            </label>
            <textarea
              id="waiter-note"
              className="form-input call-waiter-note"
              rows={4}
              placeholder="Anything else we should know?"
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                clearFeedback();
              }}
            />
          </div>

          {submitError && <p className="call-waiter-message call-waiter-message--error" role="alert">{submitError}</p>}
          <button
            className="btn btn-primary btn-block call-waiter-submit"
            type="submit"
            disabled={
              typesStatus !== "succeeded" ||
              types.length === 0 ||
              isSubmitting ||
              !selectedTableId ||
              (tablesStatus === "loading" && !selectedTable)
            }
          >
            {isSubmitting ? "Submitting…" : "Submit Service Request"}
          </button>
        </form>
      </section>
    </main>
  );
}
