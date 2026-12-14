import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { signatureColors, type SignatureColor } from "./InkColorPicker";

const handwritingFonts = [
    "Herr Von Muellerhoff",
    "Satisfy",
    "Alex Brush",
    "Allura",
    "Great Vibes",
    "Parisienne",
    "Sacramento",
    "Dancing Script",
    "Caveat",
    "Marck Script",
    "Bad Script",
    "Zeyada",
    "Petit Formal Script",
    "Mrs Saint Delafield",
    "Pinyon Script",
    "Tangerine",
] as const;

export interface TypedSignatureDetails {
    name: string;
    fontFamily: (typeof handwritingFonts)[number];
    color: SignatureColor;
}

interface TypedSignatureProps {
    onClose: (saved: boolean) => void;
    onSave: (file: File, details: TypedSignatureDetails) => Promise<boolean>;
    initialDetails: TypedSignatureDetails | null;
}

const TypedSignature = ({
    onClose,
    onSave,
    initialDetails,
}: TypedSignatureProps) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [name, setName] = useState(initialDetails?.name ?? "");
    const [fontFamily, setFontFamily] = useState<
        TypedSignatureDetails["fontFamily"]
    >(initialDetails?.fontFamily ?? "Herr Von Muellerhoff");
    const [color, setColor] = useState<TypedSignatureDetails["color"]>(
        initialDetails?.color ?? "#172747",
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const signatureName = name.trim().replace(/\s+/g, " ");
    const fontWeight = fontFamily === "Tangerine" ? 700 : 400;

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => {
            if (dialog?.open) dialog.close();
        };
    }, []);

    const changeFont = () => {
        setFontFamily((current) => {
            const otherFonts = handwritingFonts.filter(
                (font) => font !== current,
            );
            return (
                otherFonts[Math.floor(Math.random() * otherFonts.length)] ??
                current
            );
        });
    };

    const save = async () => {
        if (!signatureName || saving) return;
        setSaving(true);
        setError(null);

        try {
            const fontSize = 120;
            const font = `${fontWeight} ${fontSize}px "${fontFamily}"`;
            await document.fonts.load(font, signatureName);
            const canvas = document.createElement("canvas");
            let context = canvas.getContext("2d");
            if (!context) throw new Error("Could not create the signature.");
            context.font = font;
            const metrics = context.measureText(signatureName);
            const padding = 20;
            const left = Math.ceil(metrics.actualBoundingBoxLeft);
            const right = Math.ceil(metrics.actualBoundingBoxRight);
            const ascent = Math.ceil(metrics.actualBoundingBoxAscent);
            const descent = Math.ceil(metrics.actualBoundingBoxDescent);
            canvas.width = Math.max(1, left + right + padding * 2);
            canvas.height = Math.max(1, ascent + descent + padding * 2);
            context = canvas.getContext("2d");
            if (!context) throw new Error("Could not create the signature.");
            context.font = font;
            context.fillStyle = color;
            context.textBaseline = "alphabetic";
            context.fillText(signatureName, padding + left, padding + ascent);

            const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob(resolve, "image/png"),
            );
            if (!blob) throw new Error("Could not create the signature.");
            const saved = await onSave(
                new File([blob], "typed-signature.png", { type: "image/png" }),
                { name: signatureName, fontFamily, color },
            );
            if (saved) onClose(true);
            else setError("Could not use this signature. Please try again.");
        } catch {
            setError("Could not create this signature. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <dialog
            ref={dialogRef}
            className="signature-dialog typed-signature-dialog"
            aria-labelledby="typed-signature-title"
            onCancel={(event) => {
                event.preventDefault();
                if (!saving) onClose(false);
            }}
        >
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                <div className="signature-dialog-header">
                    <div>
                        <h2 id="typed-signature-title">Type your name</h2>
                        <p>We’ll turn it into a signature for your PDF.</p>
                    </div>
                    <button
                        className="signature-dialog-close"
                        type="button"
                        aria-label="Close typed signature"
                        disabled={saving}
                        onClick={() => onClose(false)}
                    >
                        ×
                    </button>
                </div>
                <div className="typed-signature-body">
                    <label htmlFor="signature-name">Your name</label>
                    <input
                        id="signature-name"
                        type="text"
                        autoComplete="name"
                        maxLength={40}
                        placeholder="Enter your name"
                        value={name}
                        onChange={(event) => {
                            setName(event.target.value);
                            setError(null);
                        }}
                        autoFocus
                    />
                    <div
                        className="typed-selected-preview"
                        aria-label="Selected signature preview"
                    >
                        {signatureName ? (
                            <span
                                style={{
                                    fontFamily: `"${fontFamily}", cursive`,
                                    fontWeight,
                                    color,
                                }}
                            >
                                {signatureName}
                            </span>
                        ) : (
                            <span className="typed-preview-empty">
                                Type your name to preview
                            </span>
                        )}
                    </div>
                    <div className="typed-style-controls">
                        <button
                            className="secondary-button typed-change-font"
                            type="button"
                            onClick={changeFont}
                        >
                            Change font
                        </button>
                        <div
                            className={`signature-palette${paletteOpen ? " is-open" : ""}`}
                            role="group"
                            aria-label="Ink color"
                        >
                            <span className="typed-ink-label">Ink color</span>
                            <div
                                className="signature-palette-options"
                                aria-hidden={!paletteOpen}
                                inert={!paletteOpen}
                            >
                                {signatureColors.map((option) => (
                                    <button
                                        key={option.name}
                                        type="button"
                                        className="signature-palette-option"
                                        aria-label={`${option.name} ink`}
                                        aria-pressed={color === option.value}
                                        tabIndex={paletteOpen ? 0 : -1}
                                        disabled={saving}
                                        style={
                                            {
                                                "--swatch": option.value,
                                            } as CSSProperties
                                        }
                                        onClick={() => {
                                            setColor(option.value);
                                            setPaletteOpen(false);
                                        }}
                                    />
                                ))}
                            </div>
                            <button
                                className="signature-palette-toggle"
                                type="button"
                                aria-label={
                                    paletteOpen
                                        ? "Close ink colors"
                                        : "Choose ink color"
                                }
                                aria-expanded={paletteOpen}
                                disabled={saving}
                                style={{ "--swatch": color } as CSSProperties}
                                onClick={() =>
                                    setPaletteOpen((current) => !current)
                                }
                            >
                                <span aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                </div>
                {error && (
                    <p className="signature-pad-error" role="alert">
                        {error}
                    </p>
                )}
                <div className="signature-dialog-actions">
                    <button
                        className="secondary-button"
                        type="button"
                        disabled={saving}
                        onClick={() => onClose(false)}
                    >
                        Cancel
                    </button>
                    <button
                        className="primary-button"
                        type="submit"
                        disabled={!signatureName || saving}
                    >
                        {saving ? "Adding signature…" : "Use signature"}
                    </button>
                </div>
            </form>
        </dialog>
    );
};

export default TypedSignature;
