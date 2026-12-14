export const signatureColors = [
    { name: "Black", value: "#1b1b1b" },
    { name: "Navy", value: "#172747" },
    { name: "Blue", value: "#2563eb" },
    { name: "Red", value: "#c43d48" },
    { name: "Green", value: "#247a59" },
    { name: "Purple", value: "#7651b5" },
] as const;

export type SignatureColor = (typeof signatureColors)[number]["value"];

interface InkColorPickerProps {
    value: SignatureColor | null;
    onChange: (color: SignatureColor | null) => void;
    allowOriginal?: boolean;
    disabled?: boolean;
    className?: string;
}

const InkColorPicker = ({
    value,
    onChange,
    allowOriginal = false,
    disabled = false,
    className = "",
}: InkColorPickerProps) => (
    <div
        className={`ink-color-picker ${className}`.trim()}
        role="group"
        aria-label="Ink color"
    >
        <span>Ink color</span>
        <div className="ink-color-options">
            {allowOriginal && (
                <button
                    className="ink-color-option ink-color-original"
                    type="button"
                    aria-label="Original colors"
                    aria-pressed={value === null}
                    title="Original colors"
                    disabled={disabled}
                    onClick={() => onChange(null)}
                />
            )}
            {signatureColors.map((option) => (
                <button
                    key={option.name}
                    className="ink-color-option"
                    type="button"
                    aria-label={`${option.name} ink`}
                    aria-pressed={value === option.value}
                    title={option.name}
                    disabled={disabled}
                    style={{ backgroundColor: option.value }}
                    onClick={() => onChange(option.value)}
                />
            ))}
        </div>
    </div>
);

export default InkColorPicker;
