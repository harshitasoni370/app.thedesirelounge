import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCart } from "@/context/CartContext";
import { useToast } from "@/context/ToastContext";
import { getCartMutationErrorMessage } from "@/api/cart.api";
import { formatAED } from "@/utils/format";
import type { MenuItem } from "@/types/menu.types";
import staticImage from "@/assets/images/staticimage.jpg";
import { getImageUrl } from "@/utils/imageUrl";

export function ProductCartAction({ product }: { product: MenuItem }) {
  const { addToCart, items, setQty } = useCart();
  const { showToast } = useToast();
  const [sizePickerOpen, setSizePickerOpen] = useState(false);
  const [portionQuantity, setPortionQuantity] = useState(1);
  const dialogRef = useRef<HTMLElement | null>(null);
  const productCartItems = items.filter((item) => (item.menuItemId || item.id) === product.id);
  const sizeOptions = [
    ...(product.halfPrice != null && product.halfPrice > 0
      ? [{ label: "Half" as const, price: product.halfPrice }]
      : []),
    ...(product.fullPrice != null && product.fullPrice > 0
      ? [{ label: "Full" as const, price: product.fullPrice }]
      : []),
  ];
  const cartItemForSize = (variant: "Half" | "Full") =>
    productCartItems.find((item) => item.variant === variant);
  const plainCartItem = productCartItems.find((item) => !item.variant);
  const variantCartItems = productCartItems.filter((item) => item.variant);

  const addProduct = (item: MenuItem, quantity: number, successMessage: string, onSuccess?: () => void) => {
    void addToCart(item, quantity)
      .then(() => {
        showToast(successMessage);
        onSuccess?.();
      })
      .catch((error: unknown) => {
        console.error("Could not add item to cart", error);
        showToast(getCartMutationErrorMessage(error));
      });
  };

  const handleAdd = () => {
    addProduct(product, 1, `${product.name} added to cart`);
  };

  const openSizePicker = () => {
    setPortionQuantity(1);
    setSizePickerOpen(true);
  };

  const handleAddSize = (variant: "Half" | "Full", price: number) => {
    const sizedProduct: MenuItem = {
      ...product,
      id: `${product.id}::${variant.toLowerCase()}`,
      menuItemId: product.id,
      variant,
      price,
    };
    addProduct(
      sizedProduct,
      portionQuantity,
      `${portionQuantity} ${variant} portion${portionQuantity === 1 ? "" : "s"} of ${product.name} added to cart`,
      () => {
        setSizePickerOpen(false);
        setPortionQuantity(1);
      }
    );
  };

  useEffect(() => {
    if (!sizePickerOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSizePickerOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    dialogRef.current?.focus();

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [sizePickerOpen]);

  return (
    <>
      <div className="menu-card__actions">
        {(sizeOptions.length === 0 ? !plainCartItem : variantCartItems.length === 0) && (
          <button
            type="button"
            className="menu-card__add"
            onClick={sizeOptions.length > 0 ? openSizePicker : handleAdd}
          >
            + Add to Cart
          </button>
        )}
        {sizeOptions.length === 0 && plainCartItem && (
          <div className="menu-card__quantity-control" aria-label={`${product.name} quantity`}>
            <button
              type="button"
              aria-label={`Decrease ${product.name} quantity`}
              disabled={!plainCartItem}
              onClick={() => {
                if (plainCartItem) setQty(plainCartItem.id, plainCartItem.qty - 1);
              }}
            >
              −
            </button>
            <output aria-live="polite">{plainCartItem.qty}</output>
            <button
              type="button"
              aria-label={`Increase ${product.name} quantity`}
              onClick={() => handleAdd()}
            >
              +
            </button>
          </div>
        )}
        {sizeOptions.length > 0 && variantCartItems.length > 0 && (
          <>
            <output className="menu-card__total-quantity" aria-live="polite">
              Qty: {variantCartItems.reduce((total, item) => total + item.qty, 0)}
            </output>
            <div className="menu-card__variant-quantities">
              {sizeOptions.map(({ label, price }) => {
                const item = cartItemForSize(label);
                if (!item) return null;
                return (
                  <div className="menu-card__variant-quantity" key={label}>
                    <span>{label}</span>
                    <div className="menu-card__quantity-control" aria-label={`${label} portion quantity`}>
                      <button
                        type="button"
                        aria-label={`Decrease ${label} quantity`}
                        onClick={() => setQty(item.id, item.qty - 1)}
                      >
                        −
                      </button>
                      <output aria-live="polite">{item.qty}</output>
                      <button
                        type="button"
                        aria-label={`Increase ${label} quantity`}
                        onClick={() => addProduct({
                            ...product,
                            id: `${product.id}::${label.toLowerCase()}`,
                            menuItemId: product.id,
                            variant: label,
                            price,
                          }, 1, `${label} portion of ${product.name} added to cart`)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="menu-card__quantity-add"
              aria-label={`Add another portion of ${product.name}`}
              onClick={openSizePicker}
            >
              +
            </button>
          </>
        )}
      </div>
      {sizePickerOpen && (
        createPortal(
          <div
            className="size-picker"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSizePickerOpen(false);
            }}
          >
            <section
              ref={dialogRef}
              className="size-picker__dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby={`size-picker-title-${product.id}`}
              tabIndex={-1}
            >
              <button
                type="button"
                className="size-picker__close"
                aria-label="Close size selection"
                onClick={() => setSizePickerOpen(false)}
              >
                ×
              </button>
              <p className="size-picker__eyebrow">Choose your portion</p>
              <h2 id={`size-picker-title-${product.id}`}>{product.name}</h2>
              <div className="size-picker__quantity">
                <span>Quantity</span>
                <div className="size-picker__quantity-control" aria-label="Portion quantity">
                  <button
                    type="button"
                    aria-label="Decrease portion quantity"
                    disabled={portionQuantity <= 1}
                    onClick={() => setPortionQuantity((quantity) => Math.max(1, quantity - 1))}
                  >
                    −
                  </button>
                  <output aria-live="polite">{portionQuantity}</output>
                  <button
                    type="button"
                    aria-label="Increase portion quantity"
                    onClick={() => setPortionQuantity((quantity) => quantity + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="size-picker__options">
                {sizeOptions.map((option) => (
                  <button
                    type="button"
                    className="size-picker__option"
                    key={option.label}
                    onClick={() => handleAddSize(option.label, option.price)}
                  >
                    <span>{option.label}</span>
                    <strong>{formatAED(option.price)}</strong>
                  </button>
                ))}
              </div>
            </section>
          </div>,
          document.body
        )
      )}

    </>
  );
}

export function ProductCard({ product, priority = false }: { product: MenuItem; priority?: boolean }) {
  const imageSrc = getImageUrl(product.image) || staticImage;

  return (
    <article className="menu-card" data-product={product.id}>
      <div className="menu-card__media">
        <img
          src={imageSrc}
          alt={product.name}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          width={400}
          height={300}
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = staticImage;
          }}
        />
      </div>
      <div className="menu-card__body">
        <h3 className="menu-card__name">{product.name}</h3>
        <p className="menu-card__desc">{product.description}</p>
        <div className="menu-card__footer">
          <span className="menu-card__price">{formatAED(product.price)}</span>
          <ProductCartAction product={product} />
        </div>
      </div>
    </article>
  );
}
