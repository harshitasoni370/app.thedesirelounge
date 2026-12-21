import { useRef } from "react";
import { NavIcon } from "@/components/ui/Icon";
import type { TableOption } from "@/api/table.api";
import type { CountryCode } from "libphonenumber-js/max";
import { CountryCodeSelect } from "@/components/checkout/CountryCodeSelect";

interface Props {
  customerName: string;
  country: CountryCode;
  onCountryChange: (country: CountryCode) => void;
  mobile: string;
  onMobileChange: (value: string) => void;
  lookupError: string | null;
  onChangeNumber: () => void;
  table: string;
  tableId: string;
  tables: TableOption[];
  tablesLoading: boolean;
  onTableChange: (id: string) => void;
  showTableField: boolean;
  isLiveSportsReservation: boolean;
  isReservationCheckout: boolean;
  reservationDate: string;
  today: string;
  reservationDateMin: string;
  reservationDateMax: string;
  reservationTime: string;
  onReservationDateChange: (value: string) => void;
  onReservationTimeChange: (value: string) => void;
  hideCustomerMobile?: boolean;
  hideOrderDateTime?: boolean;
}

export function ReturningGuestSummary({
  customerName,
  country,
  onCountryChange,
  mobile,
  onMobileChange,
  lookupError,
  onChangeNumber,
  table,
  tableId,
  tables,
  tablesLoading,
  onTableChange,
  showTableField,
  isLiveSportsReservation,
  isReservationCheckout,
  reservationDate,
  today,
  reservationDateMin,
  reservationDateMax,
  reservationTime,
  onReservationDateChange,
  onReservationTimeChange,
  hideCustomerMobile = false,
  hideOrderDateTime = false,
}: Props) {
  const mobileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="checkout-fields checkout-fields--stack">
      {/* {customerName && <p className="returning-customer-name">Ordering as <strong>{customerName}</strong></p>} */}
      {!hideCustomerMobile && <div className="form-group">
        <label className="form-label" htmlFor="returning-mobile">Mobile Number</label>
        <div className="field-input field-input--phone">
          <span className="field-input__icon" aria-hidden="true">
            <NavIcon name="phone" />
          </span>
          <CountryCodeSelect country={country} onChange={onCountryChange} />
          <input
            ref={mobileInputRef}
            id="returning-mobile"
            className="form-input"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={15}
            placeholder="Enter your mobile number"
            value={mobile}
            onChange={(event) => onMobileChange(event.target.value)}
            aria-invalid={Boolean(lookupError)}
            aria-describedby={lookupError ? "returning-mobile-error" : undefined}
            required
          />
        </div>
        {/* <button
          type="button"
          className="returning-mobile-change"
          onClick={() => {
            onChangeNumber();
            mobileInputRef.current?.focus();
          }}
        >
          Change number
        </button> */}
        {lookupError && (
          <p id="returning-mobile-error" className="checkout-inline-error" role="alert">
            {lookupError}
          </p>
        )}
      </div>}

      {showTableField && <div className="form-group">
        <label className="form-label">Table Number</label>
        <div className="field-input">
          <span className="field-input__icon" aria-hidden="true">
            <NavIcon name="table" />
          </span>
          <select
            className="form-select"
            aria-label="Table Number"
            value={tableId}
            onChange={(event) => onTableChange(event.target.value)}
            disabled={tablesLoading}
          >
            <option value="">{tablesLoading ? "Loading tables…" : "Select a table"}</option>
            {tableId && !tables.some((option) => option.id === tableId) && (
              <option value={tableId}>{table || "Current table"}</option>
            )}
            {tables.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}{option.code ? ` (${option.code})` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>}

      {!hideOrderDateTime && <div className="form-group">
        <label className="form-label" htmlFor="returning-order-date">
          {isReservationCheckout ? "Reservation Date" : "Order Date"}
        </label>
        <input
          id="returning-order-date"
          className="form-input"
          type="date"
          min={reservationDateMin || today}
          max={reservationDateMax || undefined}
          value={reservationDate}
          onChange={(event) => onReservationDateChange(event.target.value)}
          required
        />
      </div>}

      {!hideOrderDateTime && <div className="form-group">
        <label className="form-label" htmlFor="returning-order-time">
          {isReservationCheckout ? "Reservation Time" : "Order Time"}
        </label>
        <input
          id="returning-order-time"
          className="form-input"
          type="time"
          value={reservationTime}
          onChange={(event) => onReservationTimeChange(event.target.value)}
          required
        />
      </div>}
    </div>
  );
}
