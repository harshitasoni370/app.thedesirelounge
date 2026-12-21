interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  inputMode?: "numeric";
  autoComplete?: string;
  min?: string;
  max?: string;
  maxLength?: number;
  required?: boolean;
  disabled?: boolean;
}

export function CustomerAuthInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
  autoComplete,
  min,
  max,
  maxLength,
  required = false,
  disabled = false,
}: Props) {
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        className="form-input"
        type={type}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
        min={min}
        max={max}
        maxLength={maxLength}
        value={value}
        disabled={disabled}
        onChange={(event) =>
          onChange(inputMode === "numeric" ? event.target.value.replace(/\D/g, "") : event.target.value)
        }
        required={required}
      />
    </div>
  );
}
