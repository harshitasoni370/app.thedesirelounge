import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useCart } from "@/context/CartContext";
import { NavIcon } from "@/components/ui/Icon";
import { useHeaderScrolled } from "@/hooks/useHeaderScrolled";
import { URLS } from "@/config/urls";
import { useSession } from "@/context/SessionContext";
import { useCategories } from "@/hooks/useCategories";
import { getImageUrl } from "@/utils/imageUrl";
import { useAppSelector } from "@/store/hooks";
import { selectQrContext } from "@/store/slices/qrContextSlice";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { useToast } from "@/context/ToastContext";
import {
  fetchTables,
  findMatchingTable,
  type TableOption,
} from "@/api/table.api";
import { getCustomerAuthErrorMessage } from "@/api/customerAuth.api";

import "@/styles/aiOrder.css";
export type MenuView = "grid" | "table";

export function DigitalLoungeHomeLink() {
  const { session, websiteConfig } = useSession();
  const qrContext = useAppSelector(selectQrContext);
  const location = useLocation();

  const digitalLoungeHref = (() => {
    if (!websiteConfig?.digitalLoungeUrl) return undefined;

    const url = new URL(websiteConfig.digitalLoungeUrl, window.location.origin);
    const sourceParams = new URLSearchParams();
    if (session.source === "qr") {
      Object.entries(qrContext.params).forEach(([key, value]) =>
        sourceParams.set(key, value),
      );
      new URLSearchParams(location.search).forEach((value, key) =>
        sourceParams.set(key, value),
      );
    }

    const companyId = session.companyId || websiteConfig.companyId;
    const branchId = session.branchId || websiteConfig.branchId;
    if (companyId) sourceParams.set("companyId", companyId);
    if (branchId) sourceParams.set("branchId", branchId);
    if (session.source === "qr") {
      const tableNumber = session.tableNumber || session.tableName;
      if (session.tableId) sourceParams.set("tableId", session.tableId);
      if (tableNumber) sourceParams.set("tableNumber", tableNumber);
      if (session.sessionId) sourceParams.set("sessionId", session.sessionId);
    }
    sourceParams.forEach((value, key) => url.searchParams.set(key, value));

    return url.toString();
  })();

  return (
    <a
      href={digitalLoungeHref}
      className="icon-btn header__home"
      aria-label="Go to Digital Lounge home"
      aria-disabled={!websiteConfig?.digitalLoungeUrl}
      title="Home"
    >
      <NavIcon name="home" />
    </a>
  );
}

export function Header({
  menuView,
  onMenuViewChange,
  searchQuery,
  onSearchQueryChange,
  showCategorySelect = true,
}: {
  menuView?: MenuView;
  onMenuViewChange?: (view: MenuView) => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  /** Controls the "jump to a subcategory" dropdown — only meaningful on pages that browse items. */
  showCategorySelect?: boolean;
} = {}) {
  const { count } = useCart();
  const {
    session,
    websiteConfig,
    deviceId,
    setTableNumber,
    diningSessionEnded,
  } = useSession();
  const qrContext = useAppSelector(selectQrContext);
  const { customer, isLoading: isCustomerLoading, logout } = useCustomerAuth();
  const { showToast } = useToast();
  const scrolled = useHeaderScrolled();
  const location = useLocation();
  const navigate = useNavigate();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const siteName =
    websiteConfig?.siteName ||
    websiteConfig?.companyName ||
    "The Desire Sheesha Lounge";
  const companyId = session.companyId || websiteConfig?.companyId;
  const branchId = session.branchId || websiteConfig?.branchId;
  const [tables, setTables] = useState<TableOption[]>([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const selectedTable = findMatchingTable(
    tables,
    session.tableId || "",
    session.tableNumber || session.tableName || "",
  );
  const tableLabel =
    selectedTable?.name || session.tableName || session.tableNumber;
  const tableSelectionId = selectedTable?.id || session.tableId || "";
  const [brandWord, ...brandDescription] = siteName
    .trim()
    .replace(/^the\s+/i, "")
    .split(/\s+/);
  const logoTitle = brandWord ? `The ${brandWord}` : siteName;
  const logoTag =
    brandDescription.join(" ") || websiteConfig?.branchName || "Sheesha Lounge";
  const logoUrl = getImageUrl(websiteConfig?.logoUrl) || URLS.assets.logo;
  const params = new URLSearchParams(location.search);
  const reservationCategory = params.get("reservationCategory");
  const qrHomeParams = new URLSearchParams(qrContext.params);
  params.forEach((value, key) => qrHomeParams.set(key, value));
  if (session.source === "qr") {
    if (session.companyId) qrHomeParams.set("companyId", session.companyId);
    if (session.branchId) qrHomeParams.set("branchId", session.branchId);
    if (session.tableId) qrHomeParams.set("tableId", session.tableId);
    if (session.tableNumber)
      qrHomeParams.set("tableNumber", session.tableNumber);
    if (session.sessionId) qrHomeParams.set("sessionId", session.sessionId);
  }
  const qrHomeSearch = qrHomeParams.size ? `?${qrHomeParams.toString()}` : "";

  const isCheckout = location.pathname === "/checkout";

  useEffect(() => {
    if (!branchId) {
      setTables([]);
      return;
    }

    let cancelled = false;
    setTablesLoading(true);
    fetchTables(branchId)
      .then((result) => {
        if (!cancelled) setTables(result);
      })
      .catch((error) => {
        console.error("Could not load header table options", error);
        if (!cancelled) setTables([]);
      })
      .finally(() => {
        if (!cancelled) setTablesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [branchId]);

  const openLogin = (returnToCurrentPage = true) => {
    const loginParams = new URLSearchParams(location.search);
    if (session.companyId) loginParams.set("companyId", session.companyId);
    if (session.branchId) loginParams.set("branchId", session.branchId);
    if (session.source === "qr") {
      if (session.tableId) loginParams.set("tableId", session.tableId);
      if (session.tableNumber)
        loginParams.set("tableNumber", session.tableNumber);
      if (session.sessionId) loginParams.set("sessionId", session.sessionId);
    }
    if (deviceId) loginParams.set("deviceId", deviceId);
    loginParams.set("auth", "login");
    // const returnTo = location.pathname === "/confirm"
    //   ? `/categories${returnToCurrentPage ? location.search : ""}`
    //   : location.pathname !== "/checkout" && returnToCurrentPage
    //     ? `${location.pathname}${location.search}`
    //     : null;
    // if (returnTo) {
    //   loginParams.set("returnTo", returnTo);
    // } else {
    //   loginParams.delete("returnTo");
    // }

    let returnTo: string | null = null;

    if (returnToCurrentPage) {
      if (location.pathname === "/confirm") {
        returnTo = `/categories${location.search}`;
      } else {
        const backParams = new URLSearchParams(location.search);
        backParams.delete("auth");
        backParams.delete("returnTo");
        backParams.delete("guest");
        const query = backParams.toString();
        returnTo = `${location.pathname}${query ? `?${query}` : ""}`;
      }
    } else if (location.pathname === "/confirm") {
      returnTo = "/categories";
    }

    loginParams.delete("guest");

    const alreadyOnLogin =
      new URLSearchParams(location.search).get("auth") === "login";

    if (!alreadyOnLogin) {
      if (returnTo) loginParams.set("returnTo", returnTo);
      else loginParams.delete("returnTo");
    }
    if (!returnToCurrentPage) {
      [
        "type",
        "tableCode",
        "tableId",
        "uidTableId",
        "tableNumber",
        "tableNo",
        "tableName",
        "name",
        "location",
        "sessionId",
        "tableSessionId",
        "uidSessionId",
        "Table-Session-Id",
      ].forEach((key) => loginParams.delete(key));
    }
    navigate({ pathname: "/checkout", search: `?${loginParams.toString()}` });
  };

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    try {
      await logout();
      showToast("You have been logged out");
      if (location.pathname === "/confirm") openLogin(false);
    } catch (error) {
      console.error("Could not complete customer logout", error);
      showToast(
        getCustomerAuthErrorMessage(
          error,
          "We couldn't log you out. Please try again.",
        ),
      );
    }
  };

  useEffect(() => {
    if (!accountMenuOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!accountRef.current?.contains(event.target as Node))
        setAccountMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [accountMenuOpen]);

  const hideCartIcon =
    params.get("hideCardIcon") === "true" ||
    isCheckout ||
    Boolean(
      params.get("gameName") ||
      params.get("bookingType") ||
      [
        "TABLE_RESERVATION",
        "EVENT",
        "OFFER",
        "EXCLUSIVE_OFFER",
        "CUSTOM_MOMENT",
      ].includes(reservationCategory || ""),
    );

  const { categories } = useCategories(
    menuView !== undefined && showCategorySelect ? branchId || null : null,
    companyId || null,
  );
  const categoriesWithSubcategories = categories.filter(
    (category) => category.subCategories.length > 0,
  );
  const currentSubcategoryId =
    (location.state as { subcategoryId?: string } | null)?.subcategoryId || "";

  const handleCategoryChange = (subcategoryId: string) => {
    const subcategory = categories
      .flatMap((category) => category.subCategories)
      .find((item) => item.id === subcategoryId);
    if (!subcategory) return;

    navigate(
      { pathname: "/menu", search: location.search },
      {
        state: {
          subcategoryId: subcategory.id,
          categoryId: subcategory.categoryId,
        },
      },
    );
  };

  // The toolbar layout (wrap actions onto their own row on small screens)
  // kicks in whenever the header carries menu controls or a search box.
  const showSearch = searchQuery !== undefined && Boolean(onSearchQueryChange);
  const isToolbar = menuView !== undefined || showSearch;

  return (
    <>
      <header
        className={`hero__top${scrolled ? " is-scrolled" : ""}${isToolbar ? " hero__top--menu" : ""}`}
      >
        <Link
          to={{
            pathname: "/",
            search: session.source === "qr" ? qrHomeSearch : "",
          }}
          className="logo"
        >
          <img
            src={logoUrl}
            alt={`${siteName} logo`}
            className="logo__mark"
            width={42}
            height={42}
            loading="eager"
            decoding="async"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />

          <span className="logo__copy">
            <span className="logo__text">{logoTitle}</span>
            <span className="logo__tag">{logoTag}</span>
          </span>
        </Link>

        <div
          className={`header__actions${isToolbar ? " header__actions--menu-view" : ""}`}
        >
          {showSearch && (
            <input
              type="search"
              className="header__search"
              aria-label="Search"
              placeholder="Search"
              value={searchQuery}
              onChange={(event) =>
                onSearchQueryChange?.(event.currentTarget.value)
              }
            />
          )}
          {menuView !== undefined && onMenuViewChange && showCategorySelect && (
            <select
              className="header__category-select"
              aria-label="Menu category"
              value={currentSubcategoryId}
              onChange={(event) =>
                handleCategoryChange(event.currentTarget.value)
              }
            >
              <option value="" disabled>
                Categories
              </option>
              {categoriesWithSubcategories.map((category) => (
                <optgroup key={category.id} label={category.name}>
                  {category.subCategories.map((subcategory) => (
                    <option key={subcategory.id} value={subcategory.id}>
                      {subcategory.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
          {menuView !== undefined && onMenuViewChange && (
            <select
              className="header__view-select"
              aria-label="Menu view"
              value={menuView}
              onChange={(event) => {
                const view = event.currentTarget.value;
                if (view === "grid" || view === "table") onMenuViewChange(view);
              }}
            >
              <option value="grid">Grid</option>
              <option value="table">Table</option>
            </select>
          )}
          {session.source === "qr" && diningSessionEnded ? (
            <span className="header__table" aria-label="Dining session ended">
              Session ended · rescan QR
            </span>
          ) : branchId ? (
            <label className="header__table-control" aria-label="Table number">
              <span>Table No.</span>
              <select
                className="header__table-select"
                aria-label="Select your table"
                value={tableSelectionId}
                disabled={tablesLoading || tables.length === 0}
                title={
                  tablesLoading
                    ? "Loading restaurant tables"
                    : tables.length === 0
                      ? "No restaurant tables available"
                      : undefined
                }
                onChange={(event) => {
                  const selected = tables.find(
                    (table) => table.id === event.currentTarget.value,
                  );
                  setTableNumber(selected?.name || "", selected?.id || "");
                }}
              >
                {tableSelectionId &&
                  !tables.some((table) => table.id === tableSelectionId) && (
                    <option value={tableSelectionId}>{tableLabel}</option>
                  )}
                <option value="">
                  {tablesLoading ? "Loading tables…" : "Select table"}
                </option>
                {tables.map((table) => (
                  <option key={table.id} value={table.id}>
                    {table.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {customer ? (
            <div className="header__account" ref={accountRef}>
              <button
                type="button"
                className="header__account-button"
                aria-label={`Account: ${customer.name || customer.mobile}`}
                aria-expanded={accountMenuOpen}
                aria-controls="header-account-menu"
                onClick={() => setAccountMenuOpen((open) => !open)}
              >
                <svg
                  className="header__account-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="3.5" />
                  <path d="M5 20c.8-3.5 3.2-5.3 7-5.3s6.2 1.8 7 5.3" />
                </svg>
                <span>{customer.name || customer.mobile}</span>
                <svg
                  className="header__account-chevron"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m3 4.5 3 3 3-3" />
                </svg>
              </button>
              {accountMenuOpen && (
                <div
                  className="header__account-menu"
                  id="header-account-menu"
                  aria-label="Account options"
                >
                  {tableLabel && (
                    <span className="header__account-menu-table">
                      Table {tableLabel}
                    </span>
                  )}
                  <Link
                    to="/orders?all=true"
                    onClick={() => setAccountMenuOpen(false)}
                  >
                    Order History
                  </Link>
                  <Link to="/profile" onClick={() => setAccountMenuOpen(false)}>
                    Addresses
                  </Link>
                  <button type="button" onClick={handleLogout}>
                    Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="header__login-button"
              onClick={() => openLogin()}
              disabled={isCustomerLoading}
            >
              {isCustomerLoading ? "Checking…" : "Login"}
            </button>
          )}
          <DigitalLoungeHomeLink />
          <Link
            to={{
              pathname: "/ai-order",
            }}
            className="icon-btn header__cart"
            aria-label="Smart Order - Type or speak your order"
            title="Smart Order"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9.5 3 11.5 8.5 17 10.5 11.5 12.5 9.5 18 7.5 12.5 2 10.5 7.5 8.5 9.5 3Z" />
              <path d="M18 2v6M15 5h6" />
              <path d="M19 14v8M15 18h8" />
            </svg>

            {/* <span className="ai-order-fab__text">
              <strong>Smart Order</strong>
              <small>Type or speak your order</small>
            </span> */}
          </Link>
          {!hideCartIcon && (
            <Link
              to="/cart"
              className="icon-btn header__cart"
              aria-label="Open cart"
            >
              <NavIcon name="cart" />
              <span className={`badge${count > 0 ? " is-visible" : ""}`}>
                {count}
              </span>
            </Link>
          )}
        </div>
      </header>
      {/* <div className="ai-order-fab-group">
        {showCallWaiter && (
          <Link
            to={{
              pathname: "/call-waiter",
              search: callWaiterSearch ? `?${callWaiterSearch}` : "",
            }}
            className="ai-order-fab"
            aria-label="Call waiter for assistance"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
              <path d="M10 21h4" />
            </svg>

            <span className="ai-order-fab__text">
              <strong>Call Waiter</strong>
              <small>Need assistance?</small>
            </span>
          </Link>
        )}

        <Link
          to={{
            pathname: "/ai-order",
            search: callWaiterSearch ? `?${callWaiterSearch}` : "",
          }}
          className="ai-order-fab"
          aria-label="Smart Order - Type or speak your order"
          title="Smart Order"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9.5 3 11.5 8.5 17 10.5 11.5 12.5 9.5 18 7.5 12.5 2 10.5 7.5 8.5 9.5 3Z" />
            <path d="M18 2v6M15 5h6" />
            <path d="M19 14v8M15 18h8" />
          </svg>

          <span className="ai-order-fab__text">
            <strong>Smart Order</strong>
            <small>Type or speak your order</small>
          </span>
        </Link>
      </div> */}
    </>
  );
}
