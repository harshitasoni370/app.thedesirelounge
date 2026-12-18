import { useEffect, useRef, useState } from "react";
import { MapLocationPicker } from "@/components/checkout/MapLocationPicker";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import {
  deleteCustomerAddress,
  fetchCustomerAddresses,
  persistCustomerAddress,
} from "@/api/customerAddress.api";
import { NavIcon } from "@/components/ui/Icon";
import type { CustomerAddress } from "@/types/cart.types";

interface CustomerAddressBookProps {
  customerId: string;
  heading?: string;
  headingId?: string;
  headingDescription?: string;
  headingNote?: string;
  onAddAddress?: () => void;
  value?: CustomerAddress | null;
  onChange?: (address: CustomerAddress | null) => void;
  required?: boolean;
  serviceableAreas?: string[] | null;
  mode?: "checkout" | "manage";
}

const EMIRATES = ["Abu Dhabi", "Ajman", "Dubai", "Fujairah", "Ras Al Khaimah", "Sharjah", "Umm Al Quwain"];

function createEmptyAddress(): CustomerAddress {
  return {
    id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `address-${Date.now()}`,
    label: "Home",
    building: "",
    unit: "",
    street: "",
    area: "",
    emirate: "",
    landmark: "",
    latitude: null,
    longitude: null,
    mapsUrl: "",
    instructions: "",
    isDefault: false,
  };
}

function addressDescription(address: CustomerAddress): string {
  return [address.building, address.unit, address.street, address.area, address.emirate]
    .filter(Boolean)
    .join(", ");
}

function addressMapUrl(address: CustomerAddress): string | null {
  if (address.mapsUrl) return address.mapsUrl;
  if (address.latitude == null || address.longitude == null) return null;
  return `https://maps.google.com/?q=${address.latitude},${address.longitude}`;
}

function addressIsServiceable(address: CustomerAddress, serviceableAreas: string[] | null | undefined): boolean | null {
  if (!serviceableAreas?.length) return null;
  const location = `${address.area} ${address.emirate}`.toLowerCase();
  return serviceableAreas.some((area) => location.includes(area.trim().toLowerCase()));
}

export function CustomerAddressBook({
  customerId,
  heading,
  headingId,
  headingDescription,
  headingNote,
  onAddAddress,
  value = null,
  onChange,
  required = false,
  serviceableAreas,
  mode = "checkout",
}: CustomerAddressBookProps) {
  const { token, isLoading: authLoading } = useCustomerAuth();
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [draft, setDraft] = useState<CustomerAddress | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const isManageMode = mode === "manage";
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (authLoading) {
      setIsLoading(true);
      return;
    }
    if (!token) {
      setAddresses([]);
      setError("Sign in to load and save delivery addresses.");
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setAddresses([]);
    setIsLoading(true);
    setError("");
    fetchCustomerAddresses(token, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setAddresses(loaded);
        if (!isManageMode && !valueRef.current) {
          const defaultAddress = loaded.find((address) => address.isDefault);
          if (defaultAddress) onChangeRef.current?.(defaultAddress);
          else if (required && loaded.length === 0) setDraft(createEmptyAddress());
        }
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load customer addresses", loadError);
        const status =
          typeof loadError === "object" && loadError !== null && "response" in loadError
            ? (loadError as { response?: { status?: number } }).response?.status
            : undefined;
        setError(
          status === 401
            ? "Your sign-in could not be verified. Please sign in again to load saved addresses."
            : loadError instanceof Error
              ? loadError.message
              : "Could not load your saved addresses."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [authLoading, customerId, isManageMode, required, token]);

  const updateDraft = <K extends keyof CustomerAddress>(key: K, next: CustomerAddress[K]) => {
    setDraft((current) => current ? { ...current, [key]: next } : current);
  };

  const startNew = () => {
    setError("");
    setDraft({ ...createEmptyAddress(), isDefault: addresses.length === 0 });
  };

  const startEdit = (address: CustomerAddress) => {
    setError("");
    setDraft({ ...address });
  };

  const saveDraft = async () => {
    if (!draft) return;
    const missingDetails = [
      !draft.building.trim() && "building",
      !draft.street.trim() && "street",
      !draft.area.trim() && "area",
      !draft.emirate && "emirate",
    ].filter((detail): detail is string => Boolean(detail));
    if (missingDetails.length) {
      setError(`Missing required details: ${missingDetails.join(", ")}.`);
      return;
    }
    const nextAddress = {
      ...draft,
      building: draft.building.trim(),
      unit: draft.unit.trim(),
      street: draft.street.trim(),
      area: draft.area.trim(),
      landmark: draft.landmark.trim(),
      instructions: draft.instructions.trim(),
      mapsUrl: draft.latitude != null && draft.longitude != null
        ? `https://www.openstreetmap.org/?mlat=${draft.latitude}&mlon=${draft.longitude}#map=17/${draft.latitude}/${draft.longitude}`
        : draft.mapsUrl,
      isDefault: draft.isDefault || addresses.length === 0,
    };
    setIsSaving(true);
    try {
      const saved = await persistCustomerAddress(token, nextAddress);
      setAddresses((current) => current.map((address) => ({
        ...address,
        isDefault: saved.isDefault ? address.id === saved.id : address.isDefault,
      })).filter((address) => address.id !== saved.id).concat(saved));
      onChange?.(saved);
      setDraft(null);
      setError("");
    } catch (saveError: unknown) {
      console.error("Could not save customer address", saveError);
      setError(saveError instanceof Error ? saveError.message : "Could not save this address. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const setDefault = async (address: CustomerAddress) => {
    setError("");
    setIsSaving(true);
    try {
      const updated = await persistCustomerAddress(token, { ...address, isDefault: true });
      setAddresses((current) => current.map((item) => ({ ...item, isDefault: item.id === updated.id })));
      if (value?.id === updated.id) onChange?.(updated);
    } catch (saveError: unknown) {
      console.error("Could not update the default customer address", saveError);
      setError(saveError instanceof Error ? saveError.message : "Could not update the default address.");
    } finally {
      setIsSaving(false);
    }
  };

  const removeAddress = async (address: CustomerAddress) => {
    if (!window.confirm(`Delete the ${address.label.toLowerCase()} address? This cannot be undone.`)) return;
    const addressId = address.serverAddressId || address.id;
    setError("");
    setIsSaving(true);
    try {
      await deleteCustomerAddress(token, addressId);
      const remaining = addresses.filter((item) => item.id !== address.id);
      setAddresses(remaining);
      if (value?.id === address.id) onChange?.(remaining.find((item) => item.isDefault) || null);

      try {
        const refreshed = await fetchCustomerAddresses(token);
        setAddresses(refreshed);
        if (value?.id === address.id) onChange?.(refreshed.find((item) => item.isDefault) || null);
      } catch (refreshError: unknown) {
        console.error("Address was deleted, but the address list could not be refreshed", refreshError);
        setError("Address deleted, but the list could not be refreshed. Reload the page.");
      }
    } catch (deleteError: unknown) {
      console.error("Could not delete customer address", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete this address. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const selectedAddress = value ? addresses.find((address) => address.id === value.id) || value : null;
  const selectedAddressMapUrl = selectedAddress ? addressMapUrl(selectedAddress) : null;
  const sortedAddresses = [...addresses].sort((first, second) => Number(second.isDefault) - Number(first.isDefault));
  const serviceability = selectedAddress ? addressIsServiceable(selectedAddress, serviceableAreas) : null;
  const addAddressButton = (
    <button
      type="button"
      className="btn btn-primary customer-address-book__add"
      disabled={isSaving}
      onClick={onAddAddress || startNew}
    >
      <span aria-hidden="true">+</span>
      Add address
    </button>
  );

  return (
    <section className="customer-address-book" aria-label={isManageMode ? "Saved addresses" : "Delivery address"}>
      {heading ? (
        <div className="customer-address-book__toolbar customer-address-book__toolbar--heading">
          <div className="customer-address-book__heading-copy">
            <h2 id={headingId} className="customer-address-book__heading">{heading}</h2>
            {headingDescription && <p>{headingDescription}</p>}
            {headingNote && <p className="customer-address-book__note">{headingNote}</p>}
          </div>
          {!draft && addAddressButton}
        </div>
      ) : (
        !draft && <div className="customer-address-book__toolbar">{addAddressButton}</div>
      )}
      {isLoading && <p className="form-help" role="status">Loading saved addresses…</p>}
      {addresses.length > 0 && !draft && (
        <>
          {isManageMode ? (
            <div className="customer-address-book__list">
              {sortedAddresses.map((address) => {
                const mapUrl = addressMapUrl(address);
                return (
                  <article className="customer-address" key={address.id}>
                    <div className="customer-address__details">
                      <div className="customer-address__title">
                        <strong>{address.label}</strong>
                        {address.isDefault && (
                          <span className="customer-address__default">
                            <NavIcon name="check" />
                            Default
                          </span>
                        )}
                      </div>
                      <p>{addressDescription(address)}</p>
                      {address.landmark && <small>Landmark: {address.landmark}</small>}
                      {address.instructions && <small>Delivery instructions: {address.instructions}</small>}
                      {mapUrl && (
                        <a className="customer-address__map-link" href={mapUrl} target="_blank" rel="noopener noreferrer">
                          View on map
                        </a>
                      )}
                    </div>
                    <div className="customer-address__actions">
                      {!address.isDefault && (
                        <button
                          type="button"
                          className="customer-address__icon-button"
                          aria-label={`Set ${address.label} as default`}
                          title="Set as default"
                          disabled={isSaving}
                          onClick={() => void setDefault(address)}
                        >
                          <NavIcon name="star" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="customer-address__icon-button"
                        aria-label={`Edit ${address.label} address`}
                        title="Edit address"
                        disabled={isSaving}
                        onClick={() => startEdit(address)}
                      >
                        <NavIcon name="edit" />
                      </button>
                      <button
                        type="button"
                        className="customer-address__icon-button customer-address__icon-button--danger"
                        aria-label={`Delete ${address.label} address`}
                        title="Delete address"
                        disabled={isSaving}
                        onClick={() => void removeAddress(address)}
                      >
                        <NavIcon name="trash" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label" htmlFor="saved-delivery-address">Saved address{required ? " *" : ""}</label>
              <select
                id="saved-delivery-address"
                className="form-select form-select--full"
                value={selectedAddress?.id || ""}
                required={required}
                onChange={(event) => onChange?.(addresses.find((address) => address.id === event.target.value) || null)}
              >
                <option value="">Choose an address</option>
                {selectedAddress && !addresses.some((address) => address.id === selectedAddress.id) && (
                  <option value={selectedAddress.id}>{selectedAddress.label} — Current address</option>
                )}
                {sortedAddresses.map((address) => <option value={address.id} key={address.id}>{address.label}{address.isDefault ? " · Default" : ""} — {addressDescription(address)}</option>)}
              </select>
            </div>
          )}
          {!isManageMode && serviceability === false && <p className="checkout-inline-error" role="alert">This location is outside the restaurant’s configured delivery areas.</p>}
        </>
      )}

      {selectedAddress && !isManageMode && !draft && (
        <div className="customer-address__selected">
          <div className="customer-address__details">
            <div className="customer-address__title">
              <strong>{selectedAddress.label}</strong>
              {selectedAddress.isDefault && (
                <span className="customer-address__default">
                  <NavIcon name="check" />
                  Default
                </span>
              )}
            </div>
            <p>{addressDescription(selectedAddress)}</p>
            {selectedAddress.landmark && <small>Landmark: {selectedAddress.landmark}</small>}
            {selectedAddress.instructions && <small>Delivery instructions: {selectedAddress.instructions}</small>}
            {selectedAddressMapUrl && (
              <a className="customer-address__map-link" href={selectedAddressMapUrl} target="_blank" rel="noopener noreferrer">
                View on map
              </a>
            )}
          </div>
          <button
            type="button"
            className="customer-address__icon-button"
            aria-label={`Edit ${selectedAddress.label} address`}
            title="Edit address"
            onClick={() => startEdit(selectedAddress)}
          >
            <NavIcon name="edit" />
          </button>
        </div>
      )}

      {error && !draft && <p className="checkout-inline-error" role="alert">{error}</p>}
      {addresses.length === 0 && !draft && isManageMode && !isLoading && !error && <p className="form-help">No saved addresses yet.</p>}

      {draft && (
        <div className="customer-address-editor">
          <div className="customer-address-editor__heading"><strong>{addresses.some((address) => address.id === draft.id) ? "Edit address" : "New delivery address"}</strong>{isManageMode && <button type="button" className="btn btn-outline" disabled={isSaving} onClick={() => setDraft(null)}>Cancel</button>}</div>
          <div className="checkout-fields checkout-fields--grid">
            <div className="form-group"><label className="form-label" htmlFor="address-label">Address label</label><select id="address-label" className="form-select form-select--full" value={draft.label} onChange={(event) => updateDraft("label", event.target.value as CustomerAddress["label"])}><option>Home</option><option>Office</option><option>Other</option></select></div>
            <div className="form-group"><label className="form-label" htmlFor="address-building">Building / Villa *</label><input id="address-building" className="form-input" value={draft.building} onChange={(event) => updateDraft("building", event.target.value)} autoComplete="address-line1" required /></div>
            <div className="form-group"><label className="form-label" htmlFor="address-unit">Flat / Office</label><input id="address-unit" className="form-input" value={draft.unit} onChange={(event) => updateDraft("unit", event.target.value)} autoComplete="address-line2" /></div>
            <div className="form-group"><label className="form-label" htmlFor="address-street">Street *</label><input id="address-street" className="form-input" value={draft.street} onChange={(event) => updateDraft("street", event.target.value)} required /></div>
            <div className="form-group"><label className="form-label" htmlFor="address-area">Area *</label><input id="address-area" className="form-input" value={draft.area} onChange={(event) => updateDraft("area", event.target.value)} required /></div>
            <div className="form-group"><label className="form-label" htmlFor="address-emirate">Emirate *</label><select id="address-emirate" className="form-select form-select--full" value={draft.emirate} onChange={(event) => updateDraft("emirate", event.target.value)} required><option value="">Select emirate</option>{EMIRATES.map((emirate) => <option key={emirate}>{emirate}</option>)}</select></div>
            <div className="form-group"><label className="form-label" htmlFor="address-landmark">Landmark</label><input id="address-landmark" className="form-input" value={draft.landmark} onChange={(event) => updateDraft("landmark", event.target.value)} /></div>
            <div className="form-group"><label className="form-label" htmlFor="address-instructions">Delivery instructions</label><textarea id="address-instructions" className="form-input" value={draft.instructions} onChange={(event) => updateDraft("instructions", event.target.value)} rows={3} /></div>
          </div>
          <MapLocationPicker
            latitude={draft.latitude}
            longitude={draft.longitude}
            onChange={(latitude, longitude) => setDraft((current) => current ? {
              ...current,
              latitude,
              longitude,
              building: "",
              unit: "",
              street: "",
              area: "",
              emirate: "",
              landmark: "",
            } : current)}
            onAddressResolved={(resolved) => setDraft((current) => current ? {
              ...current,
              building: resolved.building || current.building,
              unit: resolved.unit || current.unit,
              street: resolved.street || current.street,
              area: resolved.area || current.area,
              emirate: EMIRATES.includes(resolved.emirate) ? resolved.emirate : current.emirate,
              landmark: resolved.landmark || current.landmark,
            } : current)}
          />
          <label className="customer-address-editor__checkbox"><input type="checkbox" checked={draft.isDefault} onChange={(event) => updateDraft("isDefault", event.target.checked)} /> Set as default address</label>
          {error && <p className="checkout-inline-error" role="alert">{error}</p>}
          <button type="button" className="btn btn-primary" disabled={isSaving} onClick={() => void saveDraft()}>
            {isSaving ? "Saving…" : isManageMode ? "Save address" : "Save and use this address"}
          </button>
        </div>
      )}

    </section>
  );
}