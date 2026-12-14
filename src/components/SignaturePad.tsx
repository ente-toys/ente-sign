import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type PointerEvent,
} from "react";
import { signatureColors, type SignatureColor } from "./InkColorPicker";

interface Point {
    x: number;
    y: number;
}

interface InkParticle extends Point {
    vx: number;
    vy: number;
    radius: number;
    delay: number;
}

type InputMode = "cursor" | "direct";
type Phase = "ready" | "recording" | "review";
const strokeWidths = [
    { name: "Fine", value: 1.8, dot: 5 },
    { name: "Regular", value: 2.8, dot: 9 },
    { name: "Bold", value: 5.2, dot: 14 },
] as const;
type StrokeWidth = (typeof strokeWidths)[number]["value"];

export interface DrawnSignatureDetails {
    strokes: Point[][];
    drawingSize: { width: number; height: number };
    color: SignatureColor;
    strokeWidth: StrokeWidth;
}

interface SignaturePadProps {
    initialDetails?: DrawnSignatureDetails;
    onClose: (saved: boolean) => void;
    onSave: (file: File, details: DrawnSignatureDetails) => Promise<boolean>;
}

// The same curves are used for live ink, resizing, and the transparent export.
const drawStrokes = (
    context: CanvasRenderingContext2D,
    strokes: Point[][],
    color: SignatureColor,
    strokeWidth: StrokeWidth,
) => {
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = strokeWidth;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of strokes) {
        const first = stroke[0];
        if (!first) continue;
        context.beginPath();
        if (stroke.length === 1) {
            context.arc(first.x, first.y, strokeWidth / 2, 0, Math.PI * 2);
            context.fill();
            continue;
        }
        context.moveTo(first.x, first.y);
        for (let i = 1; i < stroke.length - 1; i++) {
            const point = stroke[i]!;
            const next = stroke[i + 1]!;
            context.quadraticCurveTo(
                point.x,
                point.y,
                (point.x + next.x) / 2,
                (point.y + next.y) / 2,
            );
        }
        const last = stroke[stroke.length - 1]!;
        context.lineTo(last.x, last.y);
        context.stroke();
    }
};

const sampleInkParticles = (
    strokes: Point[][],
    width: number,
    height: number,
    color: SignatureColor,
    strokeWidth: StrokeWidth,
): InkParticle[] => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(width));
    canvas.height = Math.max(1, Math.ceil(height));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return [];
    drawStrokes(context, strokes, color, strokeWidth);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const bounds = strokes
        .flat()
        .reduce(
            (result, point) => ({
                minX: Math.min(result.minX, point.x),
                maxX: Math.max(result.maxX, point.x),
                minY: Math.min(result.minY, point.y),
                maxY: Math.max(result.maxY, point.y),
            }),
            {
                minX: Infinity,
                maxX: -Infinity,
                minY: Infinity,
                maxY: -Infinity,
            },
        );
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const particles: InkParticle[] = [];
    let samples = 0;
    const maxParticles = 520;
    for (let y = 0; y < canvas.height; y += 2) {
        for (let x = 0; x < canvas.width; x += 2) {
            if (data[(y * canvas.width + x) * 4 + 3]! < 70) continue;
            samples++;
            // Reservoir sampling keeps the burst distributed across long strokes.
            const slot =
                particles.length < maxParticles
                    ? particles.length
                    : Math.floor(Math.random() * samples);
            if (slot >= maxParticles) continue;
            const angle =
                Math.atan2(y - centerY, x - centerX) +
                (Math.random() - 0.5) * 1.3;
            const speed = 34 + Math.random() * 90;
            particles[slot] = {
                x,
                y,
                vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 20,
                vy: Math.sin(angle) * speed - 18,
                radius:
                    (1.1 + Math.random() * 0.9) *
                    Math.min(1.4, strokeWidth / 2.8),
                delay: Math.random() * 0.1,
            };
        }
    }
    return particles;
};

const SignaturePad = ({ initialDetails, onClose, onSave }: SignaturePadProps) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const inkCursorRef = useRef<HTMLSpanElement>(null);
    const [initialStrokes] = useState(() =>
        initialDetails?.strokes.map((stroke) => [...stroke]) ?? [],
    );
    const strokesRef = useRef([...initialStrokes]);
    const strokeRef = useRef<Point[] | null>(null);
    const activePointerRef = useRef<number | null>(null);
    const drawingSizeRef = useRef<{ width: number; height: number } | null>(
        initialDetails?.drawingSize ?? null,
    );
    const frameRef = useRef<number | null>(null);
    const clearFrameRef = useRef<number | null>(null);
    const clearProgressRef = useRef<number | null>(null);
    const clearParticlesRef = useRef<InkParticle[]>([]);
    const clearingRef = useRef(false);
    const modeRef = useRef<InputMode>("cursor");
    const initialPhase = initialStrokes.length ? "review" : "ready";
    const phaseRef = useRef<Phase>(initialPhase);
    const savingRef = useRef(false);
    const [mode, setMode] = useState<InputMode>("cursor");
    const [phase, setPhase] = useState<Phase>(initialPhase);
    const [hasInk, setHasInk] = useState(initialStrokes.length > 0);
    const [saving, setSaving] = useState(false);
    const [committing, setCommitting] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [thicknessOpen, setThicknessOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [color, setColor] = useState<SignatureColor>(
        initialDetails?.color ?? "#172747",
    );
    const [strokeWidth, setStrokeWidth] = useState<StrokeWidth>(
        initialDetails?.strokeWidth ?? 2.8,
    );

    const changePhase = useCallback((next: Phase) => {
        phaseRef.current = next;
        setPhase(next);
    }, []);

    const stopStroke = useCallback(() => {
        const pointer = activePointerRef.current;
        activePointerRef.current = null;
        strokeRef.current = null;
        if (inkCursorRef.current) inkCursorRef.current.style.opacity = "0";
        if (pointer !== null && canvasRef.current?.hasPointerCapture(pointer)) {
            canvasRef.current.releasePointerCapture(pointer);
        }
    }, []);

    const finish = useCallback(() => {
        stopStroke();
        changePhase(strokesRef.current.length ? "review" : "ready");
    }, [changePhase, stopStroke]);

    useLayoutEffect(() => {
        // Compact layouts and touch-first devices get direct drawing + Done.
        // Actual touch/pen input also switches hybrids to direct drawing.
        const cursorInput = window.matchMedia(
            "(min-width: 611px) and (hover: hover) and (pointer: fine)",
        );
        const updateMode = () => {
            const next = cursorInput.matches ? "cursor" : "direct";
            if (phaseRef.current === "recording") finish();
            modeRef.current = next;
            setMode(next);
        };
        updateMode();
        cursorInput.addEventListener("change", updateMode);
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => {
            cursorInput.removeEventListener("change", updateMode);
            if (dialog?.open) dialog.close();
        };
    }, [finish]);

    const drawingBounds = useCallback(() => {
        const bounds = canvasRef.current?.getBoundingClientRect();
        if (!bounds || !bounds.width || !bounds.height) return null;
        const size = drawingSizeRef.current ?? bounds;
        const scale = Math.min(
            bounds.width / size.width,
            bounds.height / size.height,
        );
        return {
            bounds,
            scale,
            x: (bounds.width - size.width * scale) / 2,
            y: (bounds.height - size.height * scale) / 2,
            width: size.width,
            height: size.height,
        };
    }, []);

    const paint = useCallback(() => {
        const canvas = canvasRef.current;
        const area = drawingBounds();
        const context = canvas?.getContext("2d");
        if (!canvas || !context || !area) return;
        const density = Math.min(window.devicePixelRatio || 1, 2.5);
        const width = Math.round(area.bounds.width * density);
        const height = Math.round(area.bounds.height * density);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, width, height);
        context.setTransform(
            density * area.scale,
            0,
            0,
            density * area.scale,
            density * area.x,
            density * area.y,
        );
        const progress = clearProgressRef.current;
        const inkOpacity =
            progress === null ? 1 : Math.max(0, 1 - progress * 4);
        if (inkOpacity > 0) {
            context.globalAlpha = 0.38 * inkOpacity;
            context.shadowColor = color;
            context.shadowBlur = 9;
            drawStrokes(context, strokesRef.current, color, strokeWidth);
            context.globalAlpha = inkOpacity;
            context.shadowBlur = 0;
            drawStrokes(context, strokesRef.current, color, strokeWidth);
        }
        if (progress !== null) {
            context.shadowBlur = 0;
            context.fillStyle = color;
            for (const particle of clearParticlesRef.current) {
                const localProgress = Math.max(
                    0,
                    (progress - particle.delay) / (1 - particle.delay),
                );
                if (localProgress === 0) continue;
                const travel = 1 - Math.pow(1 - localProgress, 2.4);
                context.globalAlpha = Math.pow(1 - localProgress, 0.8);
                context.beginPath();
                context.arc(
                    particle.x + particle.vx * travel,
                    particle.y + particle.vy * travel + 16 * localProgress ** 2,
                    Math.max(0.1, particle.radius * (1 - 0.7 * localProgress)),
                    0,
                    Math.PI * 2,
                );
                context.fill();
            }
        }
        context.globalAlpha = 1;
    }, [color, drawingBounds, strokeWidth]);

    const schedulePaint = useCallback(() => {
        if (frameRef.current !== null) return;
        frameRef.current = window.requestAnimationFrame(() => {
            frameRef.current = null;
            paint();
        });
    }, [paint]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const observer = new ResizeObserver(() => {
            // End the current stroke before a resize changes input mapping.
            if (phaseRef.current === "recording") finish();
            paint();
        });
        observer.observe(canvas);
        paint();
        return () => {
            observer.disconnect();
            if (frameRef.current !== null) {
                cancelAnimationFrame(frameRef.current);
                frameRef.current = null;
            }
        };
    }, [finish, paint]);

    useEffect(
        () => () => {
            if (clearFrameRef.current !== null)
                cancelAnimationFrame(clearFrameRef.current);
        },
        [],
    );

    useEffect(() => {
        const interrupt = () => {
            if (phaseRef.current === "recording") finish();
        };
        const onVisibilityChange = () => {
            if (document.hidden) interrupt();
        };
        window.addEventListener("blur", interrupt);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            window.removeEventListener("blur", interrupt);
            document.removeEventListener(
                "visibilitychange",
                onVisibilityChange,
            );
        };
    }, [finish]);

    const appendPoint = (clientX: number, clientY: number) => {
        const area = drawingBounds();
        if (!area) return;
        const point = {
            x: (clientX - area.bounds.left - area.x) / area.scale,
            y: (clientY - area.bounds.top - area.y) / area.scale,
        };
        if (
            point.x < 0 ||
            point.y < 0 ||
            point.x > area.width ||
            point.y > area.height
        ) {
            // Do not clamp motion to the edge and create an unwanted border line.
            strokeRef.current = null;
            if (inkCursorRef.current) inkCursorRef.current.style.opacity = "0";
            return;
        }
        if (inkCursorRef.current) {
            inkCursorRef.current.style.left = `${clientX - area.bounds.left}px`;
            inkCursorRef.current.style.top = `${clientY - area.bounds.top}px`;
            inkCursorRef.current.style.opacity = "1";
        }
        if (!drawingSizeRef.current) {
            drawingSizeRef.current = { width: area.width, height: area.height };
        }
        let stroke = strokeRef.current;
        if (!stroke) {
            stroke = [];
            strokesRef.current.push(stroke);
            strokeRef.current = stroke;
            setHasInk(true);
            setError(null);
        }
        const previous = stroke[stroke.length - 1];
        if (
            previous &&
            Math.hypot(point.x - previous.x, point.y - previous.y) *
                area.scale <
                0.35
        )
            return;
        stroke.push(point);
        schedulePaint();
    };

    const startDirectStroke = (event: PointerEvent<HTMLElement>) => {
        if (
            savingRef.current ||
            clearingRef.current ||
            activePointerRef.current !== null
        )
            return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        event.preventDefault();
        if (event.pointerType !== "mouse" || modeRef.current !== "cursor") {
            modeRef.current = "direct";
            setMode("direct");
        }
        changePhase("recording");
        activePointerRef.current = event.pointerId;
        strokeRef.current = null;
        canvasRef.current?.setPointerCapture(event.pointerId);
        appendPoint(event.clientX, event.clientY);
    };

    const continueStroke = (event: PointerEvent<HTMLCanvasElement>) => {
        if (
            savingRef.current ||
            clearingRef.current ||
            activePointerRef.current !== event.pointerId
        )
            return;
        event.preventDefault();
        const coalesced = event.nativeEvent.getCoalescedEvents?.();
        const samples = coalesced?.length ? coalesced : [event.nativeEvent];
        for (const sample of samples)
            appendPoint(sample.clientX, sample.clientY);
    };

    const clear = () => {
        if (clearingRef.current || savingRef.current) return;
        stopStroke();
        setError(null);
        setCommitting(false);
        const reset = () => {
            strokesRef.current = [];
            drawingSizeRef.current = null;
            clearProgressRef.current = null;
            clearParticlesRef.current = [];
            clearingRef.current = false;
            clearFrameRef.current = null;
            paint();
            setHasInk(false);
            setClearing(false);
            changePhase("ready");
        };
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            reset();
            return;
        }
        const size = drawingSizeRef.current;
        if (!size) {
            reset();
            return;
        }
        clearParticlesRef.current = sampleInkParticles(
            strokesRef.current,
            size.width,
            size.height,
            color,
            strokeWidth,
        );
        clearingRef.current = true;
        setClearing(true);
        const started = performance.now();
        const animateClear = (now: number) => {
            const elapsed = Math.min(1, (now - started) / 680);
            clearProgressRef.current = elapsed;
            paint();
            if (elapsed < 1) {
                clearFrameRef.current = requestAnimationFrame(animateClear);
            } else {
                reset();
            }
        };
        clearFrameRef.current = requestAnimationFrame(animateClear);
    };

    const save = async () => {
        const drawingSize = drawingSizeRef.current;
        if (!drawingSize || !strokesRef.current.length || savingRef.current)
            return;
        finish();
        savingRef.current = true;
        setSaving(true);
        setCommitting(true);
        setError(null);
        try {
            await new Promise<void>((resolve) =>
                window.setTimeout(resolve, 360),
            );
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            for (const stroke of strokesRef.current) {
                for (const point of stroke) {
                    minX = Math.min(minX, point.x);
                    minY = Math.min(minY, point.y);
                    maxX = Math.max(maxX, point.x);
                    maxY = Math.max(maxY, point.y);
                }
            }
            const padding = 12;
            const width = maxX - minX + padding * 2;
            const height = maxY - minY + padding * 2;
            const density = Math.min(2, 2000 / Math.max(width, height));
            const cropped = document.createElement("canvas");
            cropped.width = Math.max(1, Math.ceil(width * density));
            cropped.height = Math.max(1, Math.ceil(height * density));
            const context = cropped.getContext("2d");
            if (!context) throw new Error("Could not save this drawing.");
            context.setTransform(
                density,
                0,
                0,
                density,
                (padding - minX) * density,
                (padding - minY) * density,
            );
            drawStrokes(context, strokesRef.current, color, strokeWidth);
            const blob = await new Promise<Blob | null>((resolve) =>
                cropped.toBlob(resolve, "image/png"),
            );
            if (!blob) throw new Error("Could not save this drawing.");
            const saved = await onSave(
                new File([blob], "drawn-signature.png", { type: "image/png" }),
                {
                    strokes: strokesRef.current.map((stroke) => [...stroke]),
                    drawingSize,
                    color,
                    strokeWidth,
                },
            );
            if (saved) onClose(true);
            else setError("Could not use this signature. Please try again.");
        } catch {
            setError("Could not save this drawing. Please try again.");
        } finally {
            savingRef.current = false;
            setSaving(false);
            setCommitting(false);
        }
    };

    const cursorRecording = mode === "cursor" && phase === "recording";
    const instruction =
        mode === "direct"
            ? hasInk
                ? "Add more strokes, or tap Done."
                : "Draw with your finger or stylus."
            : cursorRecording
              ? "Keep the trackpad pressed while drawing."
              : phase === "review"
                ? "Your signature is ready to add to the PDF."
                : hasInk
                  ? "Press and drag to add another stroke."
                  : "Press and drag on the trackpad to sign.";

    return (
        <dialog
            ref={dialogRef}
            className={`signature-dialog${committing ? " is-committing" : ""}`}
            aria-labelledby="signature-dialog-title"
            aria-describedby="signature-dialog-instructions"
            onKeyDownCapture={(event) => {
                if (
                    clearingRef.current ||
                    modeRef.current !== "cursor" ||
                    phaseRef.current !== "recording" ||
                    event.repeat
                )
                    return;
                // Keep OS/browser shortcuts and Tab navigation working. Ordinary
                // finishing keys must not also activate a button or scroll.
                if (
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.altKey &&
                    event.key !== "Tab"
                ) {
                    event.preventDefault();
                }
                event.stopPropagation();
                finish();
            }}
            onCancel={(event) => {
                event.preventDefault();
                if (savingRef.current) return;
                if (
                    modeRef.current === "cursor" &&
                    phaseRef.current === "recording"
                ) {
                    finish();
                    return;
                }
                onClose(false);
            }}
        >
            <div className="signature-dialog-header">
                <div>
                    <span className="signature-dialog-eyebrow">
                        DRAW SIGNATURE
                    </span>
                    <h2 id="signature-dialog-title">Sign here</h2>
                    {instruction && (
                        <p
                            id="signature-dialog-instructions"
                            aria-live="polite"
                        >
                            {instruction}
                        </p>
                    )}
                </div>
                <button
                    className="signature-dialog-close"
                    type="button"
                    aria-label="Close signature pad"
                    disabled={saving}
                    onClick={() => onClose(false)}
                >
                    ×
                </button>
            </div>
            <div className="signature-pad-shell">
                <div
                    className={`signature-pad-area${cursorRecording ? " is-drawing" : ""}${hasInk ? " has-ink" : ""}`}
                    aria-busy={clearing}
                    style={{ "--signature-ink": color } as CSSProperties}
                >
                    <canvas
                        ref={canvasRef}
                        tabIndex={0}
                        aria-label="Draw your signature"
                        aria-describedby="signature-dialog-instructions"
                        onPointerDown={startDirectStroke}
                        onPointerMove={continueStroke}
                        onPointerUp={(event) => {
                            if (activePointerRef.current !== event.pointerId)
                                return;
                            if (modeRef.current === "cursor") finish();
                            else {
                                stopStroke();
                                changePhase("review");
                            }
                        }}
                        onPointerCancel={(event) => {
                            if (activePointerRef.current !== event.pointerId)
                                return;
                            if (modeRef.current === "cursor") finish();
                            else stopStroke();
                        }}
                        onLostPointerCapture={(event) => {
                            if (activePointerRef.current !== event.pointerId)
                                return;
                            if (modeRef.current === "cursor") finish();
                            else stopStroke();
                        }}
                    />
                    <span
                        ref={inkCursorRef}
                        className="signature-ink-cursor"
                        aria-hidden="true"
                    />
                    {!hasInk && (
                        <span
                            className="signature-pad-placeholder"
                            aria-hidden="true"
                        >
                            Draw your signature
                        </span>
                    )}
                    <button
                        className="signature-pad-clear"
                        type="button"
                        onClick={clear}
                        disabled={!hasInk || saving || clearing}
                    >
                        {clearing ? "Clearing…" : "Clear"}
                    </button>
                </div>
                <div className="signature-pad-toolbar">
                    <button
                        className={`signature-pad-submit${committing ? " is-signed" : ""}`}
                        type="button"
                        onClick={() =>
                            cursorRecording ? finish() : void save()
                        }
                        disabled={
                            !hasInk ||
                            saving ||
                            clearing ||
                            (mode === "cursor" && phase === "ready")
                        }
                    >
                        <span
                            className="signature-pad-check"
                            aria-hidden="true"
                        >
                            ✓
                        </span>
                        <span>
                            {committing
                                ? "Signed"
                                : saving
                                  ? "Adding signature…"
                                  : cursorRecording
                                    ? "Finish"
                                    : mode === "direct"
                                      ? "Done"
                                      : "Use signature"}
                        </span>
                    </button>
                    <div className="signature-pad-controls">
                        <div
                            className={`signature-palette${paletteOpen ? " is-open" : ""}`}
                            role="group"
                            aria-label="Ink color"
                        >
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
                                        disabled={saving || clearing}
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
                                className="signature-tool-control"
                                type="button"
                                aria-expanded={paletteOpen}
                                disabled={saving || clearing}
                                style={{ "--swatch": color } as CSSProperties}
                                onClick={() => {
                                    setThicknessOpen(false);
                                    setPaletteOpen((current) => !current);
                                }}
                            >
                                <span
                                    className="signature-palette-toggle"
                                    aria-hidden="true"
                                >
                                    <span />
                                </span>
                                <span>Ink colour</span>
                            </button>
                        </div>
                        <div
                            className={`signature-thickness${thicknessOpen ? " is-open" : ""}`}
                            role="group"
                            aria-label="Stroke thickness"
                        >
                            <div
                                className="signature-thickness-options"
                                aria-hidden={!thicknessOpen}
                                inert={!thicknessOpen}
                            >
                                {strokeWidths.map((option) => (
                                    <button
                                        key={option.name}
                                        type="button"
                                        className="signature-thickness-option"
                                        aria-label={`${option.name} stroke`}
                                        aria-pressed={
                                            strokeWidth === option.value
                                        }
                                        tabIndex={thicknessOpen ? 0 : -1}
                                        disabled={saving || clearing}
                                        style={
                                            {
                                                "--thickness-dot": `${option.dot}px`,
                                            } as CSSProperties
                                        }
                                        onClick={() => {
                                            if (
                                                phaseRef.current === "recording"
                                            )
                                                finish();
                                            setStrokeWidth(option.value);
                                            setThicknessOpen(false);
                                        }}
                                    />
                                ))}
                            </div>
                            <button
                                className="signature-tool-control"
                                type="button"
                                aria-label={`Thickness: ${strokeWidths.find((option) => option.value === strokeWidth)?.name}`}
                                aria-expanded={thicknessOpen}
                                disabled={saving || clearing}
                                style={
                                    {
                                        "--thickness-dot": `${strokeWidths.find((option) => option.value === strokeWidth)?.dot}px`,
                                    } as CSSProperties
                                }
                                onClick={() => {
                                    setPaletteOpen(false);
                                    setThicknessOpen((current) => !current);
                                }}
                            >
                                <span
                                    className="signature-thickness-toggle"
                                    aria-hidden="true"
                                >
                                    <span />
                                </span>
                                <span>Thickness</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            {error && (
                <p className="signature-pad-error" role="alert">
                    {error}
                </p>
            )}
        </dialog>
    );
};

export default SignaturePad;
