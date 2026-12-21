import { useCallback, useState } from "react";
import VoiceRecorder from "./VoiceRecorder";
import type { AiOrderResponse } from "@/types/ai.types";

interface Props {
  onGenerate: (text: string) => void;
  onOrderGenerated: (response: AiOrderResponse) => void;
  loading: boolean;
  companyId: string;
  branchId: string;
  onBusyChange: (busy: boolean) => void;
  onEdit: () => void;
}

const MAX_LENGTH = 2000;

const EXAMPLES = [
  "Two chicken biryanis, less spicy",
  "One paneer tikka and three Coke",
  "Coke for 4 people",
];

const OrderTextInput = ({
  onGenerate,
  onOrderGenerated,
  loading,
  companyId,
  branchId,
  onBusyChange,
  onEdit,
}: Props) => {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const changeBusy = useCallback(
    (value: boolean) => {
      setBusy(value);
      onBusyChange(value);
    },
    [onBusyChange]
  );

  const update = (value: string) => {
    setText(value);
    setNotice("");
    onEdit();
  };

  const append = (value: string) => {
    const next = [text.trim(), value.trim()]
      .filter(Boolean)
      .join("\n");

    if (next.length > MAX_LENGTH) {
      setNotice(
        "Your order is too long. Shorten the text before adding more."
      );
      return false;
    }

    update(next);
    return true;
  };

const handleVoiceOrder = (response: AiOrderResponse) => {
  const transcript = response.transcript?.trim() ?? "";

  setText(transcript);

  setNotice(
    response.success &&
      response.status !== "clarification_required"
      ? "Voice order processed. Please review your items."
      : ""
  );

  onOrderGenerated(response);
};

  const canSubmit = !!text.trim() && !loading && !busy;

  return (
    <section className="order-text-section combined-input">
      <h3>What would you like to order?</h3>

      <p className="combined-help">
        Type your order or tap the microphone to speak.
      </p>

      <div className="combined-composer">
        <label
          className="order-text-label"
          htmlFor="order-textarea"
        >
          Your order
        </label>

        <textarea
          id="order-textarea"
          className="ai-textarea"
          rows={5}
          maxLength={MAX_LENGTH}
          dir="auto"
          value={text}
          disabled={loading || busy}
          onChange={(e) => update(e.target.value)}
          placeholder="Two chicken biryanis, less spicy, and three Coke…"
          onKeyDown={(e) => {
            if (
              (e.ctrlKey || e.metaKey) &&
              e.key === "Enter" &&
              canSubmit
            ) {
              e.preventDefault();
              onGenerate(text.trim());
            }
          }}
        />

        <div className="combined-meta">
          <span>
            {text.length}/{MAX_LENGTH}
          </span>

          <button
            type="button"
            disabled={loading || busy || !text}
            onClick={() => update("")}
          >
            Clear text
          </button>
        </div>

        <VoiceRecorder
          companyId={companyId}
          branchId={branchId}
          disabled={loading}
          onOrderGenerated={handleVoiceOrder}
          onBusyChange={changeBusy}
        />
      </div>

      {notice && (
        <p className="combined-help" role="status">
          {notice}
        </p>
      )}

      <p className="combined-help">
        English · Hindi · Hinglish · Arabic · Urdu
      </p>

      <button
        type="button"
        className="btn btn-primary ai-generate-btn"
        disabled={!canSubmit}
        onClick={() => onGenerate(text.trim())}
      >
        {loading ? (
          <>
            <span className="ai-spinner" />
            Please wait…
          </>
        ) : (
          "Generate order"
        )}
      </button>

      <div className="ai-examples">
        <span className="ai-examples__label">
          Try an example
        </span>

        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            className="chip"
            disabled={loading || busy}
            onClick={() => append(example)}
          >
            {example}
          </button>
        ))}
      </div>

      <p className="combined-help">
        You can review your items before adding them to your cart.
      </p>
    </section>
  );
};

export default OrderTextInput;