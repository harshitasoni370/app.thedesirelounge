import { useMemo, useState, useRef, useEffect } from "react";
import axios from "axios";
import OrderTextInput from "./OrderTextInput";
import OrderPreview from "./OrderPreview";
import "@/styles/aiOrder.css";
import { useSession } from "@/context/SessionContext";
import { URLS } from "@/config/urls";
import { useCart } from "@/context/CartContext";
import { useNavigate } from "react-router-dom";
import {
  ApiOrderItem,
  OrderItem,
  Clarification,
  AiOrderResponse,
  Candidate,
  PortionType,
} from "@/types/ai.types";
import { Header } from "../layout/Header";
import { getPortionOptions } from "@/utils/portionUtils";

const mapResponseItems = (items: ApiOrderItem[]) => {
  const matched: OrderItem[] = [];
  const clarifications: Clarification[] = [];
  const notices: string[] = [];

  items.forEach((it, idx) => {
    if (it.match_status === "matched" && it.matched_item) {
      const m = it.matched_item;

      const portionOptions = getPortionOptions(m);

      const selectedOption =
        portionOptions.length === 1
          ? portionOptions[0]
          : portionOptions.find(
              (option) => option.value === it.requested_portion,
            );

      const rate = selectedOption?.price ?? m.rate;

      matched.push({
        menuItemId: m.menu_item_id,
        name: m.item_name,
        quantity: it.quantity,

        rate,
        amount: selectedOption ? rate * it.quantity : 0,

        basePrice: m.basePrice,
        halfPrice: m.halfPrice,
        fullPrice: m.fullPrice,

        selectedPortion: selectedOption?.value,
        portionOptions,

        description: m.description,
        imagePath: m.image_path,
        specialInstructions: it.special_instructions ?? "",
      });
    }
    if (it.match_status !== "matched" && it.candidates?.length) {
      clarifications.push({
        id: `clar-${idx}`,
        requestedName: it.item_name,
        quantity: it.quantity,
        specialInstructions: it.special_instructions ?? "",
        candidates: it.candidates.map((c) => ({
          menuItemId: c.menu_item_id,
          name: c.item_name,
          rate: c.rate ?? c.price,
          description: c.description,
          imagePath: c.image_path,
        })),
      });
    }
    if (it.match_status !== "matched" && !it.candidates?.length) {
      notices.push(
        it.clarification_question ||
          `We couldn't find "${it.item_name}" on the menu.`,
      );
    }
  });

  return { matched, clarifications, notices };
};

const SmartOrder = () => {
  const previewRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const cartLock = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [clarifications, setClarifications] = useState<Clarification[]>([]);
  const [generalInstructions, setGeneralInstructions] = useState("");
  const [notices, setNotices] = useState<string[]>([]);
  const { session, websiteConfig } = useSession();
  const { addToCart } = useCart();
  const navigate = useNavigate();

  const companyId = session.companyId || websiteConfig?.companyId || "";
  const branchId = session.branchId || websiteConfig?.branchId || "";
  const url = URLS.api.orderByText;

  const handlePortionChange = (index: number, portion: PortionType) => {
    setOrderItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;

        const selectedOption = item.portionOptions?.find(
          (option) => option.value === portion,
        );

        if (!selectedOption) return item;

        return {
          ...item,
          selectedPortion: portion,
          rate: selectedOption.price,
          amount: selectedOption.price * item.quantity,
        };
      }),
    );
  };

  const handleOrderResponse = (response: AiOrderResponse) => {
    setError("");
    setOrderItems([]);
    setClarifications([]);
    setGeneralInstructions("");
    setNotices([]);

    if (response.status === "clarification_required") {
      setError(
        response.clarification_question ||
          "Please clarify your order and try again.",
      );
      return;
    }

    if (!response.success) {
      setError(response.message || "Order parsing failed.");
      return;
    }

    const { matched, clarifications, notices } = mapResponseItems(
      response.items ?? [],
    );

    setOrderItems(matched);
    setClarifications(clarifications);
    setGeneralInstructions(response.general_instructions ?? "");
    setNotices(notices);

    if (
      matched.length === 0 &&
      clarifications.length === 0 &&
      notices.length === 0
    ) {
      setError("We couldn't find anything on the menu. Please try again.");
    }
  };

  const handleGenerateOrder = async (text: string) => {
    if (loading || busy || cartBusy) return;
    if (!companyId || !branchId) {
      setError("Restaurant details are missing. Please reload.");
      return;
    }
    try {
      setLoading(true);
      setOrderItems([]);
      setClarifications([]);
      setGeneralInstructions("");
      setError("");
      setNotices([]);
      const { data } = await axios.post<AiOrderResponse>(
        url,
        {
          companyId,
          branchId,
          text,
        },
        { timeout: 180000 },
      );

      // const response = data as AiOrderResponse & {
      //   status?: string;
      //   clarification_question?: string;
      // };
      // if (response.status === "clarification_required") {
      //   setError(
      //     response.clarification_question ||
      //       "Please clarify your order and try again.",
      //   );
      //   return;
      // }
      // if (!data.success) throw new Error("Order parsing failed");

      // const { matched, clarifications, notices } = mapResponseItems(
      //   data.items ?? [],
      // );
      // setOrderItems(matched);
      // setClarifications(clarifications);
      // setGeneralInstructions(data.general_instructions ?? "");
      // setNotices(notices);

      // Only show a generic error if there's nothing at all to show
      // if (
      //   matched.length === 0 &&
      //   clarifications.length === 0 &&
      //   notices.length === 0
      // ) {
      //   setError("We couldn't find anything on the menu. Please try again.");
      // }
      handleOrderResponse(data);
    } catch (err) {
      console.error("Order generation failed:", err);
      setError("We couldn't read your order. Please try again.");
      setOrderItems([]);
      setClarifications([]);
      setNotices([]);
    } finally {
      setLoading(false);
    }
  };

  // User picked one of the suggested candidates
  const handleSelectCandidate = (
    clarificationId: string,
    candidate: Candidate,
  ) => {
    const clar = clarifications.find((c) => c.id === clarificationId);
    if (!clar) return;

    setOrderItems((prev) => {
      const rate = candidate.rate ?? candidate.price ?? 0;
      const existing = prev.findIndex(
        (i) =>
          i.menuItemId === candidate.menuItemId &&
          (i.specialInstructions || "") === (clar.specialInstructions || ""),
      );

      if (existing >= 0) {
        // Already in the order: merge quantities
        return prev.map((i, idx) =>
          idx === existing
            ? {
                ...i,
                quantity: i.quantity + clar.quantity,
                amount: i.rate * (i.quantity + clar.quantity),
              }
            : i,
        );
      }

      return [
        ...prev,
        {
          menuItemId: candidate.menuItemId,
          name: candidate.name,
          quantity: clar.quantity,
          rate,
          amount: rate * clar.quantity,
          description: candidate.description,
          imagePath: candidate.imagePath,
          specialInstructions: clar.specialInstructions,
        },
      ];
    });

    setClarifications((prev) => prev.filter((c) => c.id !== clarificationId));
  };

  const handleAddToCart = async () => {
    if (orderItems.length === 0 || cartLock.current || busy || loading) return;
    cartLock.current = true;
    setCartBusy(true);

    try {
      for (const item of orderItems) {
        const cartItem = {
          id: item.menuItemId,
          name: item.name,
          price: item.rate,
          description: item.description ?? "",
          image: item.imagePath ?? "",
          hasFoodType: false,
          subcategoryId: "",
          veg: false,
        };

        for (let i = 0; i < item.quantity; i++) {
          await addToCart(cartItem);
        }
      }

      // navigate("/cart");
    } catch (err) {
      console.error("Add to cart failed:", err);
      setError(
        "Some items may already be in your cart. Check your cart before retrying.",
      );
    } finally {
      cartLock.current = false;
      setCartBusy(false);
    }
  };

  const handleDismissClarification = (clarificationId: string) => {
    setClarifications((prev) => prev.filter((c) => c.id !== clarificationId));
  };

  const subtotal = useMemo(
    () => orderItems.reduce((sum, i) => sum + i.amount, 0),
    [orderItems],
  );
  console.log(notices, "notices");
  useEffect(() => {
    if (
      !loading &&
      !busy &&
      (orderItems.length || clarifications.length || notices.length) &&
      window.matchMedia("(max-width: 768px)").matches
    ) {
      previewRef.current?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      });
    }
  }, [loading, busy, orderItems.length, clarifications.length, notices.length]);

  const invalidatePreview = () => {
    setOrderItems([]);
    setClarifications([]);
    setGeneralInstructions("");
    setError("");
    setNotices([]);
  };

  return (
    <>
      <Header />

      <main className="smart-order">
        <header className="ai-header">
          <h2 className="ai-header__title">AI Smart Order</h2>
          <span className="menu-hero__ornament" aria-hidden="true" />
          <p className="ai-header__sub">
            Type or speak your order. We'll find your favourites on the menu.
          </p>
        </header>
        <div className="order-section">
          <div>
            <OrderTextInput
              onGenerate={handleGenerateOrder}
              onOrderGenerated={handleOrderResponse}
              loading={loading || cartBusy}
              companyId={companyId}
              branchId={branchId}
              onBusyChange={setBusy}
              onEdit={invalidatePreview}
            />
            {error && (
              <p className="ai-message ai-message--error" role="alert">
                {error}
              </p>
            )}
            
          </div>
          <div
            ref={previewRef}
            className={`ai-preview-panel${!loading && !orderItems.length && !clarifications.length ? " ai-preview-panel--empty" : ""}`}
            aria-busy={loading || cartBusy}
          >
            {loading ? (
              <section
                className="order-preview order-preview--empty"
                role="status"
              >
                <span className="ai-spinner" />{" "}
                <h3>Finding your menu items…</h3>
                <p>This may take a moment.</p>
              </section>
            ) : (
              <fieldset
                disabled={busy || cartBusy}
                className="ai-preview-fieldset"
              >
                <OrderPreview
                  items={orderItems}
                  clarifications={clarifications}
                  subtotal={subtotal}
                  generalInstructions={generalInstructions}
                  onSelectCandidate={handleSelectCandidate}
                  onDismissClarification={handleDismissClarification}
                  onAddToCart={handleAddToCart}
                  onPortionChange={handlePortionChange}
                  notices={notices}
                />
                {cartBusy && <p role="status">Adding items to your cart…</p>}
              </fieldset>
            )}
          </div>
        </div>
      </main>
    </>
  );
};

export default SmartOrder;
