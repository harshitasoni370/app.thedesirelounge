import { formatAED } from "@/utils/format";
import type { OrderPreviewProps, PortionType } from "@/types/ai.types";

const formatPrice = (n: number) => {
  return formatAED(n);
};

const OrderPreview = ({
  items,
  clarifications,
  subtotal,
  generalInstructions,
  onSelectCandidate,
  onDismissClarification,
  onPortionChange,
  onAddToCart,
  notices,
}: OrderPreviewProps) => {
  const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);

  const hasNotices = (notices?.length ?? 0) > 0;
  const hasContent = items.length > 0 || clarifications.length > 0;

  const noticeList = hasNotices && (
    <ul className="order-notices" role="status">
      {notices!.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  );
  const hasPendingPortions = items.some(
    (item) =>
      (item.portionOptions?.length ?? 0) > 1 &&
      !item.portionOptions?.some(
        (option) => option.value === item.selectedPortion,
      ),
  );

  // ---------- Empty State ----------
  if (!hasContent && !hasNotices) {
    return (
      <section className="order-preview order-preview--empty">
        <svg
          width="48"
          height="48"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9 5H5v16h14V5h-4" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6M9 16h6" />
        </svg>

        <h3>Your order preview</h3>

        <p>
          Type or speak your order, then select Generate order to see your
          selected items here.
        </p>
      </section>
    );
  }

  return (
    <section className="order-preview" aria-labelledby="order-preview-title">
      {/* ---------- Header ---------- */}

      <header className="order-preview__header">
        <h3 id="order-preview-title" className="order-preview__title">
          Your order
        </h3>

        <p className="order-preview__sub">
          {items.length} {items.length === 1 ? "item" : "items"} · {totalQty} in
          total
        </p>
      </header>
      {/* ---------- Notices ---------- */}
      {hasNotices && (
        <section
          className="order-preview"
          aria-labelledby="order-preview-title"
        >
          {noticeList}
        </section>
      )}
      {/* ---------- Clarifications ---------- */}

      {clarifications?.length > 0 && (
        <div className="clarify">
          <h4 className="clarify__title">Help us confirm your order</h4>

          <ul className="clarify__list">
            {clarifications.map((c) => {
              const hasOptions = c.candidates?.length > 0;

              return (
                <li key={c.id} className="clarify__card">
                  <div className="clarify__head">
                    <span className="clarify__icon" aria-hidden="true">
                      {hasOptions ? "?" : "!"}
                    </span>

                    <div>
                      <p className="clarify__text">
                        <strong>
                          {c.quantity} × {c.requestedName}
                        </strong>
                      </p>

                      <p className="clarify__hint">
                        {c.message ||
                          (hasOptions
                            ? "Which one did you mean?"
                            : "We couldn't find this item on the menu.")}
                      </p>
                    </div>
                  </div>

                  {/* Candidate options */}

                  {hasOptions && (
                    <div className="clarify__options">
                      {c.candidates.map((cand) => (
                        <button
                          key={cand.menuItemId}
                          type="button"
                          className="clarify__option"
                          onClick={() => onSelectCandidate(c.id, cand)}
                        >
                          <span className="clarify__option-name">
                            {cand.name}
                          </span>

                          {cand.rate !== undefined && (
                            <span className="clarify__option-price">
                              {formatPrice(cand.rate)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="clarify__actions">
                    {!hasOptions && (
                      <span className="clarify__tip">
                        Try rephrasing your order above, or skip this item.
                      </span>
                    )}

                    <button
                      type="button"
                      className="clarify__skip"
                      onClick={() => onDismissClarification(c.id)}
                    >
                      {hasOptions ? "None of these" : "Skip this item"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* ---------- Matched Items ---------- */}

      {items?.length > 0 && (
        <>
          <ul className="order-preview__list">
            {items.map((item, index) => {
              const portionOptions = item.portionOptions ?? [];

              const hasMultiplePortions = portionOptions.length > 1;

              const selectedOption = portionOptions.find(
                (option) => option.value === item.selectedPortion,
              );

              const isPortionPending = hasMultiplePortions && !selectedOption;

              return (
                <li
                  key={`${item.menuItemId}-${index}`}
                  className="order-preview__item"
                >
                  <div className="order-preview__info">
                    {/* Item name */}

                    <h4 className="order-preview__name">{item.name}</h4>

                    {/* Item price */}

                    <p className="order-preview__price">
                      {isPortionPending ? (
                        "Select a size to view price"
                      ) : (
                        <>
                          {formatPrice(item.rate)} each
                          {" · "}
                          <strong>{formatPrice(item.amount)}</strong>
                        </>
                      )}
                    </p>

                    {/* ---------- Portion Selection ---------- */}

                    {hasMultiplePortions && (
                      <div className="portion-selector">
                        <p className="portion-selector__label">
                          Select size / portion
                          <span className="portion-required">{" *"}</span>
                        </p>

                        <div
                          className="portion-selector__options"
                          role="group"
                          aria-label={`Select portion for ${item.name}`}
                        >
                          {portionOptions.map((option) => {
                            const isSelected =
                              item.selectedPortion === option.value;

                            return (
                              <button
                                key={option.value}
                                type="button"
                                aria-pressed={isSelected}
                                className={`portion-option ${
                                  isSelected ? "is-selected" : ""
                                }`}
                                onClick={() =>
                                  onPortionChange(
                                    index,
                                    option.value as PortionType,
                                  )
                                }
                              >
                                <div className="portion-option__head">
                                  <span className="portion-option__radio">
                                    {isSelected && (
                                      <span className="portion-option__dot" />
                                    )}
                                  </span>

                                  <span>{option.label}</span>
                                </div>

                                <strong>{formatPrice(option.price)}</strong>
                              </button>
                            );
                          })}
                        </div>

                        {isPortionPending && (
                          <p className="portion-selector__error" role="status">
                            Please select a size to continue.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Special instructions */}

                    {item.specialInstructions && (
                      <p className="order-preview__note">
                        Note: {item.specialInstructions}
                      </p>
                    )}
                  </div>

                  {/* Quantity */}

                  <span
                    className="qty-control__val"
                    aria-label={`Quantity: ${item.quantity}`}
                  >
                    × {item.quantity}
                  </span>
                </li>
              );
            })}
          </ul>

          {/* ---------- General Instructions ---------- */}

          {generalInstructions && (
            <div className="order-general-note">
              <strong>Special instructions</strong>

              <p>{generalInstructions}</p>
            </div>
          )}

          {/* ---------- Subtotal ---------- */}

          <div className="order-preview__total">
            <span>
              {hasPendingPortions ? "Confirmed subtotal" : "Subtotal"}
            </span>

            <strong aria-live="polite">{formatPrice(subtotal)}</strong>
          </div>

          {/* ---------- Pending Portion Message ---------- */}

          {hasPendingPortions && (
            <div className="portion-pending-message">
              Please select a size for all required items before adding them to
              your cart.
            </div>
          )}

          {/* ---------- Add to Cart ---------- */}

          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={hasPendingPortions || !items.length}
            onClick={onAddToCart}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="21" r="1" />
              <circle cx="20" cy="21" r="1" />
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>

            {hasPendingPortions
              ? "Select item size"
              : `Add ${totalQty} ${totalQty === 1 ? "item" : "items"} to cart`}
          </button>

          {!hasPendingPortions && clarifications?.length > 0 && (
            <p className="clarify__tip clarify__tip--center">
              Unconfirmed items above won't be added to your cart.
            </p>
          )}
        </>
      )}
    </section>
  );
};

export default OrderPreview;
