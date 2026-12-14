import { isColorPalette } from "@/colorPalettes";
import DocumentPreview from "@/components/DocumentPreview";
import InkColorPicker, {
    type SignatureColor,
} from "@/components/InkColorPicker";
import SignaturePad, {
    type DrawnSignatureDetails,
} from "@/components/SignaturePad";
import SigningShowcase from "@/components/SigningShowcase";
import TypedSignature, {
    type TypedSignatureDetails,
} from "@/components/TypedSignature";
import { isDesignName } from "@/designs";
import {
    editablePages,
    exportPDF,
    initialPlacement,
    openPDF,
    openSignature,
    type EditablePage,
    type OpenPDF,
    type PDFOpenProgress,
    type PlacedSignature,
    type Placement,
    type PreviewPage,
    type SignatureImage,
} from "@/pdf";
import Head from "next/head";
import { useRouter } from "next/router";
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type ChangeEvent,
    type DragEvent,
    type KeyboardEvent,
    type PointerEvent,
} from "react";

const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), max);

const noop = () => {};

const fitPlacementToPage = (
    candidate: Placement,
    page: Pick<EditablePage, "width" | "height">,
): Placement => {
    const angle = (candidate.rotation * Math.PI) / 180;
    const cosine = Math.abs(Math.cos(angle));
    const sine = Math.abs(Math.sin(angle));
    const boundingWidth =
        candidate.width * cosine +
        (candidate.height * page.height * sine) / page.width;
    const boundingHeight =
        candidate.height * cosine +
        (candidate.width * page.width * sine) / page.height;
    const fit = Math.min(1, 1 / boundingWidth, 1 / boundingHeight);
    const width = candidate.width * fit;
    const height = candidate.height * fit;
    const centerX = clamp(
        candidate.x + candidate.width / 2,
        (boundingWidth * fit) / 2,
        1 - (boundingWidth * fit) / 2,
    );
    const centerY = clamp(
        candidate.y + candidate.height / 2,
        (boundingHeight * fit) / 2,
        1 - (boundingHeight * fit) / 2,
    );
    return {
        ...candidate,
        x: centerX - width / 2,
        y: centerY - height / 2,
        width,
        height,
    };
};

const pdfOpenPercent = (progress: PDFOpenProgress) => {
    if (progress.phase === "reading") {
        return Math.round(
            (progress.loadedBytes / Math.max(progress.totalBytes, 1)) * 100,
        );
    }
    if (progress.phase === "preparing") {
        return Math.round(
            (progress.completedPages / Math.max(progress.totalPages, 1)) * 100,
        );
    }
    return 0;
};

type SignatureEditDetails =
    | { method: "draw"; drawing: DrawnSignatureDetails }
    | { method: "type"; typed: TypedSignatureDetails };

type EditorSignature = SignatureImage & { editDetails?: SignatureEditDetails };
type EditorPlacement = PlacedSignature & { image: EditorSignature };

interface AddSignatureOptions {
    editDetails?: SignatureEditDetails;
    inkColor?: SignatureColor | null;
    recolorUpload?: boolean;
    replacePlacementID?: number;
}

const ArrowIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 4v12m0 0-4.5-4.5M12 16l4.5-4.5M4 20h16" />
    </svg>
);

interface PageCanvasProps {
    preview: PreviewPage;
    scale: number;
    onReady: () => void;
}

const PageCanvas = ({ preview, scale, onReady }: PageCanvasProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [rendered, setRendered] = useState(false);

    useEffect(() => {
        if (scale <= 0) return;
        let cancelled = false;
        let cancelRender: (() => void) | undefined;
        // Keep the last bitmap visible while rendering a sharper zoom level.
        // A separate canvas also prevents overlapping PDF.js render tasks.
        const timer = window.setTimeout(() => {
            const renderScale = Math.min(
                scale * (window.devicePixelRatio || 1),
                4096 /
                    Math.max(preview.viewport.width, preview.viewport.height),
                Math.sqrt(
                    12_000_000 /
                        (preview.viewport.width * preview.viewport.height),
                ),
            );
            const viewport = preview.page.getViewport({ scale: renderScale });
            const buffer = document.createElement("canvas");
            buffer.width = Math.ceil(viewport.width);
            buffer.height = Math.ceil(viewport.height);
            const context = buffer.getContext("2d");
            if (!context) return;
            const task = preview.page.render({
                canvas: buffer,
                canvasContext: context,
                viewport,
            });
            cancelRender = () => task.cancel();
            void task.promise.then(
                () => {
                    if (cancelled) return;
                    const canvas = canvasRef.current;
                    const display = canvas?.getContext("2d");
                    if (!canvas || !display) return;
                    canvas.width = buffer.width;
                    canvas.height = buffer.height;
                    display.drawImage(buffer, 0, 0);
                    setRendered(true);
                    onReady();
                },
                (error: unknown) => {
                    if (
                        !cancelled &&
                        error instanceof Error &&
                        error.name !== "RenderingCancelledException"
                    ) {
                        console.error("Could not render PDF page", error);
                    }
                },
            );
        }, 80);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            cancelRender?.();
        };
    }, [preview, scale, onReady]);

    return (
        <div
            className="page-canvas"
            style={{
                aspectRatio: `${preview.viewport.width} / ${preview.viewport.height}`,
            }}
        >
            {!rendered && <span className="page-loading">Loading page…</span>}
            <canvas ref={canvasRef} aria-hidden="true" />
        </div>
    );
};

interface PDFPageProps {
    page: EditablePage;
    scale: number;
    index: number;
    canPlaceSignature: boolean;
    placements: EditorPlacement[];
    selectedPlacementID: number | null;
    onSelectSignature: (id: number) => void;
    onEditSignature: (item: EditorPlacement) => void;
    onPageClick: (pageIndex: number, x: number, y: number) => void;
    onChangePlacement: (id: number, placement: Placement) => void;
    onRemovePlacement: (id: number) => void;
    onPreviewReady: () => void;
}

interface Gesture {
    id: number;
    pointerID: number;
    moved: boolean;
    mode: "move" | "resize";
    corner?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
    startX: number;
    startY: number;
    start: Placement;
    width: number;
    height: number;
}

interface SignatureTap {
    id: number;
    pointerType: string;
    time: number;
    x: number;
    y: number;
}

interface RotationGesture {
    id: number;
    centerX: number;
    centerY: number;
    offset: number;
}

const PDFPage = ({
    page,
    scale,
    index,
    canPlaceSignature,
    placements,
    selectedPlacementID,
    onSelectSignature,
    onEditSignature,
    onPageClick,
    onChangePlacement,
    onRemovePlacement,
    onPreviewReady,
}: PDFPageProps) => {
    const pageRef = useRef<HTMLDivElement>(null);
    const gestureRef = useRef<Gesture | null>(null);
    const lastTapRef = useRef<SignatureTap | null>(null);
    const rotationGestureRef = useRef<RotationGesture | null>(null);
    const [isRotating, setIsRotating] = useState(false);
    const active = placements.filter(
        ({ placement }) => placement.pageIndex === index,
    );

    const constrainPlacement = (candidate: Placement): Placement =>
        fitPlacementToPage(candidate, page);

    const beginGesture = (
        event: PointerEvent<HTMLElement>,
        item: PlacedSignature,
        mode: Gesture["mode"],
        corner?: Gesture["corner"],
    ) => {
        if (!pageRef.current || !event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        onSelectSignature(item.id);
        const bounds = pageRef.current.getBoundingClientRect();
        gestureRef.current = {
            id: item.id,
            pointerID: event.pointerId,
            moved: false,
            mode,
            corner,
            startX: event.clientX,
            startY: event.clientY,
            start: item.placement,
            width: bounds.width,
            height: bounds.height,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const moveGesture = (event: PointerEvent<HTMLElement>) => {
        const gesture = gestureRef.current;
        if (!gesture || gesture.pointerID !== event.pointerId) return;
        const offsetX = event.clientX - gesture.startX;
        const offsetY = event.clientY - gesture.startY;
        if (gesture.mode === "move") {
            if (!gesture.moved && Math.hypot(offsetX, offsetY) <= 5) return;
            gesture.moved = true;
            lastTapRef.current = null;
            onChangePlacement(
                gesture.id,
                constrainPlacement({
                    ...gesture.start,
                    x: gesture.start.x + offsetX / gesture.width,
                    y: gesture.start.y + offsetY / gesture.height,
                }),
            );
        } else {
            const corner = gesture.corner ?? "bottom-right";
            const halfWidth =
                ((corner.endsWith("left") ? -1 : 1) *
                    gesture.start.width *
                    gesture.width) /
                2;
            const halfHeight =
                ((corner.startsWith("top") ? -1 : 1) *
                    gesture.start.height *
                    gesture.height) /
                2;
            const angle = (gesture.start.rotation * Math.PI) / 180;
            const radialX =
                halfWidth * Math.cos(angle) - halfHeight * Math.sin(angle);
            const radialY =
                halfWidth * Math.sin(angle) + halfHeight * Math.cos(angle);
            const factor = Math.max(
                0.06 / gesture.start.width,
                1 +
                    (offsetX * radialX + offsetY * radialY) /
                        (radialX * radialX + radialY * radialY),
            );
            const width = gesture.start.width * factor;
            const height = gesture.start.height * factor;
            onChangePlacement(
                gesture.id,
                constrainPlacement({
                    ...gesture.start,
                    x: gesture.start.x + (gesture.start.width - width) / 2,
                    y: gesture.start.y + (gesture.start.height - height) / 2,
                    width,
                    height,
                }),
            );
        }
    };

    const endGesture = (event: PointerEvent<HTMLElement>) => {
        if (gestureRef.current?.pointerID !== event.pointerId) return;
        gestureRef.current = null;
        lastTapRef.current = null;
    };

    const finishMove = (
        event: PointerEvent<HTMLDivElement>,
        item: EditorPlacement,
    ) => {
        const gesture = gestureRef.current;
        if (gesture?.pointerID !== event.pointerId) return;
        gestureRef.current = null;
        if (
            gesture.mode !== "move" ||
            gesture.moved ||
            !item.image.editDetails ||
            Math.hypot(
                event.clientX - gesture.startX,
                event.clientY - gesture.startY,
            ) > 5
        ) {
            lastTapRef.current = null;
            return;
        }
        const previous = lastTapRef.current;
        const tap = {
            id: item.id,
            pointerType: event.pointerType,
            time: event.timeStamp,
            x: event.clientX,
            y: event.clientY,
        };
        if (
            previous?.id === tap.id &&
            previous.pointerType === tap.pointerType &&
            tap.time - previous.time <= 400 &&
            Math.hypot(tap.x - previous.x, tap.y - previous.y) <= 24
        ) {
            lastTapRef.current = null;
            onEditSignature(item);
        } else {
            lastTapRef.current = tap;
        }
    };

    const handleKeyboard = (
        event: KeyboardEvent<HTMLDivElement>,
        item: EditorPlacement,
    ) => {
        if (event.target !== event.currentTarget) return;
        if (
            item.image.editDetails && (event.key === "Enter" || event.key === " ")
        ) {
            event.preventDefault();
            onEditSignature(item);
            return;
        }
        const { placement } = item;
        const direction: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
        };
        const delta = direction[event.key];
        if (!delta) return;
        event.preventDefault();
        const step = event.shiftKey ? 0.025 : 0.008;
        if (event.altKey) {
            const width = Math.max(
                0.06,
                placement.width + delta[0] * step - delta[1] * step,
            );
            const height = (width / placement.width) * placement.height;
            onChangePlacement(
                item.id,
                constrainPlacement({
                    ...placement,
                    x: placement.x + (placement.width - width) / 2,
                    y: placement.y + (placement.height - height) / 2,
                    width,
                    height,
                }),
            );
        } else {
            onChangePlacement(
                item.id,
                constrainPlacement({
                    ...placement,
                    x: placement.x + delta[0] * step,
                    y: placement.y + delta[1] * step,
                }),
            );
        }
    };

    const beginRotation = (
        event: PointerEvent<HTMLButtonElement>,
        item: PlacedSignature,
    ) => {
        if (!pageRef.current) return;
        const { placement } = item;
        event.preventDefault();
        event.stopPropagation();
        onSelectSignature(item.id);
        const bounds = pageRef.current.getBoundingClientRect();
        const centerX =
            bounds.left + (placement.x + placement.width / 2) * bounds.width;
        const centerY =
            bounds.top + (placement.y + placement.height / 2) * bounds.height;
        const pointerAngle =
            (Math.atan2(event.clientY - centerY, event.clientX - centerX) *
                180) /
            Math.PI;
        rotationGestureRef.current = {
            id: item.id,
            centerX,
            centerY,
            offset: placement.rotation - pointerAngle,
        };
        setIsRotating(true);
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const moveRotation = (
        event: PointerEvent<HTMLButtonElement>,
        item: PlacedSignature,
    ) => {
        event.stopPropagation();
        if (rotationGestureRef.current?.id !== item.id) return;
        const { placement } = item;
        const { centerX, centerY, offset } = rotationGestureRef.current;
        const pointerAngle =
            (Math.atan2(event.clientY - centerY, event.clientX - centerX) *
                180) /
            Math.PI;
        const rotation = (pointerAngle + offset + 360) % 360;
        onChangePlacement(
            item.id,
            constrainPlacement({ ...placement, rotation }),
        );
    };

    const endRotation = (event: PointerEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        rotationGestureRef.current = null;
        setIsRotating(false);
    };

    const rotateWithKeyboard = (
        event: KeyboardEvent<HTMLButtonElement>,
        item: PlacedSignature,
    ) => {
        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        const { placement } = item;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 15 : 5;
        const rotation =
            (placement.rotation +
                (event.key === "ArrowRight" ? step : -step) +
                360) %
            360;
        onChangePlacement(
            item.id,
            constrainPlacement({ ...placement, rotation }),
        );
    };

    return (
        <>
            <div
                ref={pageRef}
                className={`document-page${canPlaceSignature ? " can-place" : ""}`}
                style={{
                    width: page.width * scale,
                    height: page.height * scale,
                    visibility: scale > 0 ? "visible" : "hidden",
                }}
                onClick={(event) => {
                    lastTapRef.current = null;
                    const bounds = event.currentTarget.getBoundingClientRect();
                    onPageClick(
                        index,
                        (event.clientX - bounds.left) / bounds.width,
                        (event.clientY - bounds.top) / bounds.height,
                    );
                }}
            >
                {page.preview && (
                    <PageCanvas
                        preview={page.preview}
                        scale={scale}
                        onReady={onPreviewReady}
                    />
                )}
                {active.map((item) => {
                    const { placement, image } = item;
                    const signatureSelected = selectedPlacementID === item.id;
                    return (
                        <div
                            key={item.id}
                            className={`signature-overlay${signatureSelected ? " is-selected" : ""}`}
                            role="button"
                            tabIndex={0}
                            aria-label={
                                image.editDetails
                                    ? "Press Enter to edit the signature. Use arrow keys to move it, or hold Alt to resize."
                                    : "Move signature with arrow keys; hold Alt and press an arrow key to resize"
                            }
                            style={{
                                left: `${placement.x * 100}%`,
                                top: `${placement.y * 100}%`,
                                width: `${placement.width * 100}%`,
                                height: `${placement.height * 100}%`,
                                transform: `rotate(${placement.rotation}deg)`,
                            }}
                            onClick={(event) => {
                                event.stopPropagation();
                                onSelectSignature(item.id);
                            }}
                            onFocus={() => onSelectSignature(item.id)}
                            onPointerDown={(event) =>
                                beginGesture(event, item, "move")
                            }
                            onPointerMove={moveGesture}
                            onPointerUp={(event) => finishMove(event, item)}
                            onPointerCancel={endGesture}
                            onLostPointerCapture={endGesture}
                            onKeyDown={(event) => handleKeyboard(event, item)}
                        >
                            <img
                                src={image.url}
                                alt="Your signature"
                                draggable={false}
                                style={{ transform: "translate(-50%, -50%)" }}
                            />
                            {signatureSelected && (
                                <>
                                    {(
                                        [
                                            "top-left",
                                            "top-right",
                                            "bottom-left",
                                            "bottom-right",
                                        ] as const
                                    ).map((corner) => (
                                        <div
                                            key={corner}
                                            className={`signature-resize-handle ${corner}`}
                                            role="button"
                                            tabIndex={-1}
                                            aria-label={`Resize signature from ${corner.replace("-", " ")}`}
                                            onPointerDown={(event) =>
                                                beginGesture(
                                                    event,
                                                    item,
                                                    "resize",
                                                    corner,
                                                )
                                            }
                                            onPointerMove={moveGesture}
                                            onPointerUp={endGesture}
                                            onPointerCancel={endGesture}
                                        />
                                    ))}
                                    <button
                                        type="button"
                                        className={`signature-rotate${placement.x + placement.width > 0.84 ? " is-left" : ""}`}
                                        aria-label="Drag to rotate signature; use arrow keys to adjust"
                                        title="Drag to rotate signature"
                                        style={{
                                            transform: `translateY(-50%) rotate(${-placement.rotation}deg)`,
                                        }}
                                        onPointerDown={(event) =>
                                            beginRotation(event, item)
                                        }
                                        onPointerMove={(event) =>
                                            moveRotation(event, item)
                                        }
                                        onPointerUp={endRotation}
                                        onPointerCancel={endRotation}
                                        onLostPointerCapture={endRotation}
                                        onKeyDown={(event) =>
                                            rotateWithKeyboard(event, item)
                                        }
                                        onClick={(event) =>
                                            event.stopPropagation()
                                        }
                                    >
                                        <svg
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            aria-hidden="true"
                                        >
                                            <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v6h-6" />
                                        </svg>
                                    </button>
                                    {!isRotating && (
                                        <button
                                            type="button"
                                            className={`signature-remove${placement.y + placement.height > 0.87 ? " is-above" : ""}`}
                                            aria-label="Remove signature"
                                            title="Remove signature"
                                            style={{
                                                transform: `translateX(-50%) rotate(${-placement.rotation}deg)`,
                                            }}
                                            onPointerDown={(event) =>
                                                event.stopPropagation()
                                            }
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                onRemovePlacement(item.id);
                                            }}
                                        >
                                            <svg
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                aria-hidden="true"
                                            >
                                                <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v6m4-6v6" />
                                            </svg>
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    );
                })}
            </div>
        </>
    );
};

interface LeaveEditorDialogProps {
    onClose: () => void;
    onConfirm: () => void;
}

const LeaveEditorDialog = ({ onClose, onConfirm }: LeaveEditorDialogProps) => {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => {
            if (dialog?.open) dialog.close();
        };
    }, []);

    return (
        <dialog
            ref={dialogRef}
            className="leave-editor-dialog"
            aria-labelledby="leave-editor-title"
            aria-describedby="leave-editor-description"
            onClose={onClose}
        >
            <h2 id="leave-editor-title">Leave this document?</h2>
            <p id="leave-editor-description">
                Going back will clear this PDF and any signatures from this
                session.
            </p>
            <div className="leave-editor-actions">
                <button
                    className="secondary-button"
                    type="button"
                    autoFocus
                    onClick={() => dialogRef.current?.close()}
                >
                    Keep editing
                </button>
                <button
                    className="primary-button"
                    type="button"
                    onClick={onConfirm}
                >
                    Go back
                </button>
            </div>
        </dialog>
    );
};

const Page = () => {
    const router = useRouter();
    const designName = isDesignName(router.query.design)
        ? router.query.design
        : "meadow";
    const colorPalette = isColorPalette(router.query.palette)
        ? router.query.palette
        : "electric";
    const isElectric = designName === "meadow" && colorPalette === "electric";
    const pdfInputRef = useRef<HTMLInputElement>(null);
    const signatureInputRef = useRef<HTMLInputElement>(null);
    const signatureToolsRef = useRef<HTMLDialogElement>(null);
    const signatureSwitchRef = useRef<Animation[] | null>(null);
    const returnToMethodRef = useRef<"draw" | "type" | null>(null);
    const pdfRef = useRef<OpenPDF | null>(null);
    const signatureRef = useRef<EditorSignature | null>(null);
    const signatureAssetsRef = useRef<Set<SignatureImage>>(new Set());
    const placementIDRef = useRef(0);
    const uploadIDRef = useRef(0);
    const previewReadyRef = useRef<{
        uploadID: number;
        resolve: () => void;
    } | null>(null);
    const signatureIDRef = useRef(0);
    const disposeTimerRef = useRef<number | undefined>(undefined);
    const [pdf, setPDF] = useState<OpenPDF | null>(null);
    const [pages, setPages] = useState<EditablePage[]>([]);
    const [signature, setSignature] = useState<EditorSignature | null>(null);
    const [editingPlacement, setEditingPlacement] =
        useState<EditorPlacement | null>(null);
    const drawingDetails = editingPlacement?.image.editDetails;
    const typingDetails = (editingPlacement?.image ?? signature)?.editDetails;
    const [uploadedSignatureFile, setUploadedSignatureFile] =
        useState<File | null>(null);
    const [uploadInkColor, setUploadInkColor] = useState<SignatureColor | null>(
        null,
    );
    const [placements, setPlacements] = useState<EditorPlacement[]>([]);
    const [selectedPlacementID, setSelectedPlacementID] = useState<
        number | null
    >(null);
    const [addingAnotherSignature, setAddingAnotherSignature] = useState(false);
    const [signatureChipSelected, setSignatureChipSelected] = useState(false);
    const [pdfLoading, setPDFLoading] = useState(false);
    const [pdfOpeningFinishing, setPDFOpeningFinishing] = useState(false);
    const [pdfOpeningProgress, setPDFOpeningProgress] =
        useState<PDFOpenProgress | null>(null);
    const [signatureLoading, setSignatureLoading] = useState(false);
    const [signatureDialog, setSignatureDialog] = useState<
        "chooser" | "draw" | "type" | null
    >(null);
    const signatureToolsOpen = signatureDialog === "chooser";
    const [confirmBackOpen, setConfirmBackOpen] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [downloadComplete, setDownloadComplete] = useState(false);
    const [downloadedFile, setDownloadedFile] = useState<File | null>(null);
    const [sharing, setSharing] = useState(false);
    const [shareError, setShareError] = useState<string | null>(null);
    const [draggingPDF, setDraggingPDF] = useState(false);
    const [activePageIndex, setActivePageIndex] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const canPlaceSignature =
        signature !== null &&
        (selectedPlacementID !== null || addingAnotherSignature);

    useEffect(() => {
        // Fast Refresh and Strict Mode replay effects without discarding state.
        // Dispose only on a real unmount, so a retained PDF keeps its PDF.js worker.
        window.clearTimeout(disposeTimerRef.current);
        return () => {
            disposeTimerRef.current = window.setTimeout(() => {
                uploadIDRef.current += 1;
                void pdfRef.current?.loadingTask.destroy();
                signatureAssetsRef.current.forEach((image) =>
                    URL.revokeObjectURL(image.url),
                );
                signatureAssetsRef.current.clear();
            }, 0);
        };
    }, []);

    useEffect(() => {
        if (!pdf) return;

        const deselectOutsidePDF = (event: globalThis.PointerEvent) => {
            const target = event.target;
            if (
                !(target instanceof Element) ||
                target.closest(".signature-overlay")
            ) {
                return;
            }

            const bounds = target
                .closest(".document-page")
                ?.getBoundingClientRect();
            if (
                bounds &&
                event.clientX >= bounds.left &&
                event.clientX <= bounds.right &&
                event.clientY >= bounds.top &&
                event.clientY <= bounds.bottom
            ) {
                return;
            }

            setSelectedPlacementID(null);
            const focused = document.activeElement;
            if (
                focused instanceof HTMLElement &&
                focused.closest(".signature-overlay")
            ) {
                focused.blur();
            }
        };

        document.addEventListener("pointerdown", deselectOutsidePDF, true);
        return () => {
            document.removeEventListener("pointerdown", deselectOutsidePDF, true);
        };
    }, [pdf]);

    useLayoutEffect(() => {
        if (!signatureToolsOpen) return;
        const dialog = signatureToolsRef.current;
        dialog?.showModal();
        const method = returnToMethodRef.current;
        if (method) {
            dialog
                ?.querySelector<HTMLButtonElement>(
                    `[data-signature-method="${method}"]`,
                )
                ?.focus({ preventScroll: true });
            returnToMethodRef.current = null;
        }
        return () => {
            signatureSwitchRef.current?.forEach((animation) =>
                animation.cancel(),
            );
            signatureSwitchRef.current = null;
            if (dialog?.open) dialog.close();
        };
    }, [signatureToolsOpen]);

    const switchSignatureTool = async (
        method: "draw" | "type",
        button: HTMLButtonElement,
    ) => {
        const chooser = signatureToolsRef.current;
        if (!chooser?.open || signatureSwitchRef.current) return;

        if (
            typeof chooser.animate === "function" &&
            !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
            const selectedStyle = {
                backgroundColor: "var(--accent)",
                borderColor: "var(--accent)",
                color: "#fff",
            };
            const animations = [
                button.animate(
                    [
                        { transform: "scale(1)" },
                        {
                            ...selectedStyle,
                            transform: "scale(0.94)",
                            offset: 0.36,
                        },
                        { ...selectedStyle, transform: "scale(1)" },
                    ],
                    {
                        duration: 220,
                        easing: "cubic-bezier(0.2, 0.75, 0.3, 1)",
                        fill: "forwards",
                    },
                ),
                chooser.animate(
                    [
                        { opacity: 1, transform: "scale(1)" },
                        { opacity: 0, transform: "scale(0.98)" },
                    ],
                    {
                        delay: 175,
                        duration: 155,
                        easing: "ease-in",
                        fill: "forwards",
                    },
                ),
            ];
            signatureSwitchRef.current = animations;
            try {
                await Promise.all(
                    animations.map((animation) => animation.finished),
                );
            } catch {
                if (signatureSwitchRef.current === animations) {
                    signatureSwitchRef.current = null;
                    animations.forEach((animation) => animation.cancel());
                }
                return;
            }
        }

        if (chooser.open && chooser.isConnected) setSignatureDialog(method);
    };

    const editPlacedSignature = (item: EditorPlacement) => {
        const details = item.image.editDetails;
        if (!details || signatureDialog || signatureLoading || downloading) return;
        setEditingPlacement(item);
        setSignatureDialog(details.method);
    };

    const closeSignatureTool = (method: "draw" | "type", saved: boolean) => {
        const returnToChooser = !saved && !editingPlacement;
        if (returnToChooser) returnToMethodRef.current = method;
        setEditingPlacement(null);
        setSignatureDialog(returnToChooser ? "chooser" : null);
    };

    const onPreviewReady = useCallback(() => {
        const pending = previewReadyRef.current;
        if (!pending || pending.uploadID !== uploadIDRef.current) return;
        previewReadyRef.current = null;
        pending.resolve();
    }, []);

    const addPDF = useCallback(async (file: File) => {
        const uploadID = ++uploadIDRef.current;
        const startedAt = performance.now();
        previewReadyRef.current?.resolve();
        previewReadyRef.current = null;
        setError(null);
        setDownloadComplete(false);
        setDownloadedFile(null);
        setShareError(null);
        setPDFOpeningFinishing(false);
        setPDFOpeningProgress({
            phase: "reading",
            loadedBytes: 0,
            totalBytes: file.size,
        });
        setPDFLoading(true);
        setPDF(null);
        setPages([]);
        setPlacements([]);
        setSelectedPlacementID(null);
        setActivePageIndex(0);
        if (pdfRef.current) {
            void pdfRef.current.loadingTask.destroy();
            pdfRef.current = null;
        }
        try {
            if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
                throw new Error("Choose a PDF file to continue.");
            }
            const next = await openPDF(file, (progress) => {
                if (uploadID === uploadIDRef.current) {
                    setPDFOpeningProgress(progress);
                }
            });
            if (uploadID !== uploadIDRef.current) {
                await next.loadingTask.destroy();
                return;
            }
            pdfRef.current = next;
            const nextPages = editablePages(next);
            const firstPageReady = new Promise<void>((resolve) => {
                const timer = window.setTimeout(() => {
                    if (previewReadyRef.current?.uploadID === uploadID) {
                        previewReadyRef.current = null;
                    }
                    resolve();
                }, 12000);
                previewReadyRef.current = {
                    uploadID,
                    resolve: () => {
                        window.clearTimeout(timer);
                        resolve();
                    },
                };
            });
            setPDF(next);
            setPages(nextPages);
            if (signatureRef.current && nextPages[0]) {
                const id = ++placementIDRef.current;
                setPlacements([
                    {
                        id,
                        image: signatureRef.current,
                        placement: initialPlacement(
                            nextPages[0],
                            signatureRef.current,
                        ),
                    },
                ]);
                setSelectedPlacementID(id);
            }
            await firstPageReady;
        } catch (error) {
            if (uploadID === uploadIDRef.current) {
                setError(
                    error instanceof Error
                        ? `Could not open PDF. ${error.message}`
                        : "Could not open this PDF.",
                );
            }
        } finally {
            if (uploadID === uploadIDRef.current) {
                const remaining = 1400 - (performance.now() - startedAt);
                if (remaining > 0) {
                    await new Promise<void>((resolve) =>
                        window.setTimeout(resolve, remaining),
                    );
                }
                if (uploadID === uploadIDRef.current) {
                    setPDFOpeningFinishing(true);
                    await new Promise<void>((resolve) =>
                        window.setTimeout(resolve, 180),
                    );
                    if (uploadID === uploadIDRef.current) setPDFLoading(false);
                }
            }
        }
    }, []);

    const addSignature = useCallback(
        async (
            file: File,
            {
                editDetails,
                inkColor = null,
                recolorUpload = false,
                replacePlacementID,
            }: AddSignatureOptions = {},
        ) => {
            const signatureID = ++signatureIDRef.current;
            setError(null);
            setSignatureLoading(true);
            try {
                const next: EditorSignature = {
                    ...(await openSignature(file, inkColor ?? undefined)),
                    editDetails,
                };
                if (signatureID !== signatureIDRef.current) {
                    URL.revokeObjectURL(next.url);
                    return false;
                }
                const previous = signatureRef.current;
                signatureRef.current = next;
                signatureAssetsRef.current.add(next);
                setSignature(next);
                setSignatureChipSelected(false);
                setAddingAnotherSignature(false);
                setUploadedSignatureFile(editDetails ? null : file);
                setUploadInkColor(editDetails ? null : inkColor);
                if (replacePlacementID !== undefined) {
                    setPlacements((current) =>
                        current.map((item) => {
                            if (item.id !== replacePlacementID) return item;
                            const { placement } = item;
                            const page = pages[placement.pageIndex];
                            if (!page) return item;
                            const height =
                                (placement.width * page.width * next.height) /
                                (next.width * page.height);
                            return {
                                ...item,
                                image: next,
                                placement: fitPlacementToPage(
                                    {
                                        ...placement,
                                        height,
                                        y:
                                            placement.y +
                                            (placement.height - height) / 2,
                                    },
                                    page,
                                ),
                            };
                        }),
                    );
                    setSelectedPlacementID(replacePlacementID);
                } else if (recolorUpload && previous) {
                    setPlacements((current) =>
                        current.map((item) =>
                            item.image === previous
                                ? { ...item, image: next }
                                : item,
                        ),
                    );
                } else if (pdfRef.current && pages[activePageIndex]) {
                    const pageIndex = activePageIndex;
                    const id = ++placementIDRef.current;
                    setPlacements((current) => {
                        const placement = initialPlacement(
                            pages[pageIndex]!,
                            next,
                            pageIndex,
                        );
                        const onPage = current.filter(
                            (item) => item.placement.pageIndex === pageIndex,
                        ).length;
                        placement.y = clamp(
                            placement.y + onPage * 0.11,
                            0,
                            1 - placement.height,
                        );
                        return [...current, { id, image: next, placement }];
                    });
                    setSelectedPlacementID(id);
                }
                return true;
            } catch (error) {
                if (signatureID === signatureIDRef.current) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Could not open this signature image.",
                    );
                }
                return false;
            } finally {
                if (signatureID === signatureIDRef.current)
                    setSignatureLoading(false);
            }
        },
        [activePageIndex, pages],
    );

    const clearSignature = () => {
        signatureIDRef.current += 1;
        const currentImage = signatureRef.current;
        setPlacements((current) =>
            current.filter((item) => item.image !== currentImage),
        );
        signatureRef.current = null;
        setSignature(null);
        setSignatureChipSelected(false);
        setAddingAnotherSignature(false);
        setUploadedSignatureFile(null);
        setUploadInkColor(null);
        setSelectedPlacementID(null);
        setSignatureLoading(false);
        setError(null);
    };

    const backToUpload = () => {
        uploadIDRef.current += 1;
        previewReadyRef.current?.resolve();
        previewReadyRef.current = null;
        signatureIDRef.current += 1;
        void pdfRef.current?.loadingTask.destroy();
        pdfRef.current = null;
        signatureAssetsRef.current.forEach((image) =>
            URL.revokeObjectURL(image.url),
        );
        signatureAssetsRef.current.clear();
        signatureRef.current = null;
        setPDF(null);
        setPages([]);
        setSignature(null);
        setSignatureChipSelected(false);
        setAddingAnotherSignature(false);
        setUploadedSignatureFile(null);
        setUploadInkColor(null);
        setPlacements([]);
        setSelectedPlacementID(null);
        setActivePageIndex(0);
        setPDFLoading(false);
        setPDFOpeningFinishing(false);
        setPDFOpeningProgress(null);
        setSignatureLoading(false);
        setEditingPlacement(null);
        setSignatureDialog(null);
        setConfirmBackOpen(false);
        setDownloadComplete(false);
        setDownloadedFile(null);
        setShareError(null);
        setSharing(false);
        setDraggingPDF(false);
        setError(null);
        window.scrollTo(0, 0);
    };

    const placeSignature = (pageIndex: number, x: number, y: number) => {
        const page = pages[pageIndex];
        if (!pdf || !signature || !page) return;

        if (addingAnotherSignature || placements.length === 0) {
            const base = initialPlacement(page, signature, pageIndex);
            const id = ++placementIDRef.current;
            setPlacements((current) => [
                ...current,
                {
                    id,
                    image: signature,
                    placement: fitPlacementToPage(
                        {
                            ...base,
                            x: x - base.width / 2,
                            y: y - base.height / 2,
                        },
                        page,
                    ),
                },
            ]);
            setSelectedPlacementID(id);
            setAddingAnotherSignature(false);
            return;
        }

        const selected =
            placements.find((item) => item.id === selectedPlacementID) ??
            placements[placements.length - 1]!;
        const sourcePage = pages[selected.placement.pageIndex] ?? page;
        const width =
            (selected.placement.width * sourcePage.width) / page.width;
        const height =
            (selected.placement.height * sourcePage.height) / page.height;
        const moved = fitPlacementToPage(
            {
                ...selected.placement,
                pageIndex,
                width,
                height,
                x: x - width / 2,
                y: y - height / 2,
            },
            page,
        );
        setPlacements((current) =>
            current.map((item) =>
                item.id === selected.id ? { ...item, placement: moved } : item,
            ),
        );
        setSelectedPlacementID(selected.id);
    };

    const openSignatureChooser = () => setSignatureDialog("chooser");

    const handlePDFPageClick = (pageIndex: number, x: number, y: number) => {
        if (pdfLoading || downloading || signatureLoading || signatureDialog) {
            return;
        }
        if (canPlaceSignature) {
            placeSignature(pageIndex, x, y);
            return;
        }
        setActivePageIndex(pageIndex);
        openSignatureChooser();
    };

    const download = async () => {
        if (!pdf || placements.length === 0) return;
        setError(null);
        setShareError(null);
        setDownloadComplete(false);
        setDownloadedFile(null);
        setDownloading(true);
        try {
            const bytes = await exportPDF(pdf, pages, placements);
            const fileName = `${pdf.fileName.replace(/\.pdf$/i, "") || "document"}-signed.pdf`;
            const file = new File(
                [
                    new Blob([new Uint8Array(bytes)], {
                        type: "application/pdf",
                    }),
                ],
                fileName,
                { type: "application/pdf" },
            );
            const url = URL.createObjectURL(file);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = fileName;
            anchor.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
            setDownloadedFile(file);
            setDownloadComplete(true);
        } catch (error) {
            setError(
                error instanceof Error
                    ? `Could not create the signed PDF. ${error.message}`
                    : "Could not create the signed PDF.",
            );
        } finally {
            setDownloading(false);
        }
    };

    const shareDownloadedPDF = async () => {
        if (!downloadedFile || sharing) return;
        setShareError(null);
        let canShareFile = typeof navigator.share === "function";
        if (canShareFile && typeof navigator.canShare === "function") {
            try {
                canShareFile = navigator.canShare({ files: [downloadedFile] });
            } catch {
                canShareFile = false;
            }
        }
        if (!canShareFile) {
            setShareError(
                "This browser can't share PDF files directly. Your PDF is in Downloads, ready to share.",
            );
            return;
        }
        setSharing(true);
        try {
            await navigator.share({
                files: [downloadedFile],
                title: downloadedFile.name,
            });
        } catch (error) {
            if (
                !(error instanceof DOMException && error.name === "AbortError")
            ) {
                setShareError(
                    "Could not open sharing. You can share the downloaded PDF from your device.",
                );
            }
        } finally {
            setSharing(false);
        }
    };

    const backToEditor = () => {
        setDownloadComplete(false);
        setDownloadedFile(null);
        setShareError(null);
        setSharing(false);
    };

    const onPDFChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void addPDF(file);
    };

    const onSignatureChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void addSignature(file);
    };

    const onDrop = (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        setDraggingPDF(false);
        const file = event.dataTransfer.files[0];
        if (file) void addPDF(file);
    };

    const onUploadDragLeave = (event: DragEvent<HTMLButtonElement>) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
            event.clientX <= bounds.left ||
            event.clientX >= bounds.right ||
            event.clientY <= bounds.top ||
            event.clientY >= bounds.bottom
        ) {
            setDraggingPDF(false);
        }
    };

    return (
        <>
            <Head>
                <title>Ente Sign — Sign PDFs privately</title>
                <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
                <meta
                    name="description"
                    content="Add a signature to a PDF in your browser. Draw, type, or upload a signature, then download your signed document."
                />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
            </Head>
            <div
                className={`site-shell${pdf ? " is-editing" : ""}${designName ? ` design-${designName}` : ""}${designName === "meadow" && colorPalette && colorPalette !== "current" ? ` palette-${colorPalette}` : ""}`}
                onPointerMove={(event) => {
                    if (
                        pdf ||
                        !isElectric ||
                        event.pointerType !== "mouse"
                    ) {
                        return;
                    }
                    const bounds = event.currentTarget.getBoundingClientRect();
                    event.currentTarget.style.setProperty(
                        "--pattern-pointer-x",
                        `${event.clientX - bounds.left}px`,
                    );
                    event.currentTarget.style.setProperty(
                        "--pattern-pointer-y",
                        `${event.clientY - bounds.top}px`,
                    );
                    event.currentTarget.classList.add("has-pattern-pointer");
                }}
                onPointerLeave={(event) => {
                    event.currentTarget.classList.remove("has-pattern-pointer");
                }}
                onPointerDownCapture={(event) => {
                    if (
                        pdf &&
                        event.target instanceof Element &&
                        !event.target.closest(".signature-chip")
                    ) {
                        setSignatureChipSelected(false);
                    }
                }}
            >
                {!pdf && isElectric && (
                    <>
                        <div
                            className="landing-pattern-spotlight"
                            aria-hidden="true"
                        />
                        <div className="landing-papers" aria-hidden="true">
                            {(["warm", "blue", "rose"] as const).map((paper) => (
                                <img
                                    key={paper}
                                    className={`landing-paper landing-paper-${paper}`}
                                    src={`/landing-paper-${paper}.webp`}
                                    alt=""
                                />
                            ))}
                        </div>
                    </>
                )}
                {!pdf && (
                    <header className="site-header">
                        <a
                            className="site-brand"
                            href="/"
                            aria-label="Ente Sign home"
                        >
                            <span
                                className="site-brand-ente"
                                aria-hidden="true"
                            />
                            <span className="site-brand-tag" aria-hidden="true">
                                <img
                                    className="site-brand-sign"
                                    src="/brand-sign.png"
                                    alt=""
                                />
                            </span>
                        </a>
                    </header>
                )}

                {!pdf ? (
                    <main className="landing-screen">
                        <div className="landing-content">
                            <section
                                className="landing-copy"
                                aria-labelledby="landing-title"
                            >
                                <h1 id="landing-title">
                                    <span>Sign PDFs</span>
                                    <span>your way.</span>
                                </h1>
                                <p>
                                    Add a signature, place it on your document,
                                    and download the signed PDF.
                                </p>
                                <button
                                    type="button"
                                    className={`landing-upload${draggingPDF ? " is-dragging" : ""}`}
                                    onClick={() => pdfInputRef.current?.click()}
                                    disabled={pdfLoading}
                                    onDragEnter={() => setDraggingPDF(true)}
                                    onDragOver={(event) => {
                                        event.preventDefault();
                                        setDraggingPDF(true);
                                    }}
                                    onDragLeave={onUploadDragLeave}
                                    onDrop={onDrop}
                                >
                                    <span
                                        className="landing-upload-icon"
                                        aria-hidden="true"
                                    >
                                        {isElectric ? (
                                            <svg viewBox="0 0 24 24" fill="none">
                                                <path d="M12 16V4m-4.5 4.5L12 4l4.5 4.5M4 16v4h16v-4" />
                                            </svg>
                                        ) : (
                                            "↑"
                                        )}
                                    </span>
                                    <span className="landing-upload-copy">
                                        <strong>Drop your PDF here</strong>
                                        <small>
                                            or choose one from your device
                                        </small>
                                    </span>
                                    <span
                                        className="hero-cta"
                                        aria-hidden="true"
                                    >
                                        {pdfLoading ? "Opening…" : "Sign a PDF"}
                                    </span>
                                </button>
                                {isElectric && (
                                    <p className="landing-privacy">
                                        <svg
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            aria-hidden="true"
                                        >
                                            <rect
                                                x="5"
                                                y="10"
                                                width="14"
                                                height="11"
                                                rx="2"
                                            />
                                            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                                        </svg>
                                        Your PDF stays on your device.
                                    </p>
                                )}
                                {error && (
                                    <div className="error-message" role="alert">
                                        {error}
                                    </div>
                                )}
                            </section>
                            {!isElectric && <SigningShowcase />}
                        </div>
                        <footer className="site-footer">
                            <span>Ente Sign · PDF signing in your browser</span>
                        </footer>
                    </main>
                ) : (
                    <main className="editor-screen">
                        <div className="editor-grid" inert={downloadComplete}>
                            <DocumentPreview
                                pages={pages}
                                pageIndex={activePageIndex}
                                onPageChange={setActivePageIndex}
                                header={
                                    <div className="preview-file-controls">
                                        <button
                                            className="editor-back"
                                            type="button"
                                            onClick={() => setConfirmBackOpen(true)}
                                            aria-label="Back to upload"
                                            disabled={downloadComplete}
                                        >
                                            <span aria-hidden="true">←</span>
                                        </button>
                                        <strong>Document Preview</strong>
                                        <button
                                            className="preview-change-pdf"
                                            type="button"
                                            onClick={() => pdfInputRef.current?.click()}
                                            disabled={pdfLoading}
                                        >
                                            {pdfLoading ? "Opening…" : "Change PDF"}
                                        </button>
                                    </div>
                                }
                                footer={
                                    <div className="preview-actions">
                                        <button
                                            className="secondary-button preview-sign-button"
                                            type="button"
                                            onClick={openSignatureChooser}
                                            disabled={downloading}
                                        >
                                            Sign
                                        </button>
                                        <button
                                            className="primary-button"
                                            type="button"
                                            onClick={() => void download()}
                                            disabled={
                                                placements.length === 0 || downloading
                                            }
                                        >
                                            {downloading ? (
                                                <span
                                                    className="download-spinner"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <ArrowIcon />
                                            )}
                                            {downloading
                                                ? "Preparing PDF…"
                                                : "Download"}
                                        </button>
                                    </div>
                                }
                            >
                                {(page, index, scale) => (
                                    <PDFPage
                                        page={page}
                                        scale={scale}
                                        index={index}
                                        canPlaceSignature={canPlaceSignature}
                                        placements={placements}
                                        selectedPlacementID={
                                            selectedPlacementID
                                        }
                                        onSelectSignature={(id) => {
                                            setSelectedPlacementID(id);
                                            setAddingAnotherSignature(false);
                                        }}
                                        onEditSignature={editPlacedSignature}
                                        onPageClick={handlePDFPageClick}
                                        onChangePlacement={(id, placement) =>
                                            setPlacements((current) =>
                                                current.map((item) =>
                                                    item.id === id
                                                        ? { ...item, placement }
                                                        : item,
                                                ),
                                            )
                                        }
                                        onRemovePlacement={(id) => {
                                            setPlacements((current) =>
                                                current.filter(
                                                    (item) => item.id !== id,
                                                ),
                                            );
                                            setSelectedPlacementID(null);
                                        }}
                                        onPreviewReady={
                                            index === 0 ? onPreviewReady : noop
                                        }
                                    />
                                )}
                            </DocumentPreview>
                        </div>
                        {downloadComplete && (
                            <div
                                className="download-success-overlay"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="download-success-title"
                                aria-describedby="download-success-description"
                            >
                                <div className="download-success-content">
                                    <div
                                        className="download-success-art"
                                        aria-hidden="true"
                                    >
                                        <div className="download-success-paper">
                                            <span />
                                            <span />
                                            <span />
                                        </div>
                                        <div className="download-success-seal">
                                            <svg
                                                viewBox="0 0 48 48"
                                                fill="none"
                                            >
                                                <path d="m10 25 9 9 19-21" />
                                            </svg>
                                        </div>
                                    </div>
                                    <h2 id="download-success-title">
                                        All signed.
                                    </h2>
                                    <p id="download-success-description">
                                        Your PDF is ready to share.
                                    </p>
                                    <div className="download-success-actions">
                                        <button
                                            className="download-success-back"
                                            type="button"
                                            onClick={backToEditor}
                                        >
                                            <span aria-hidden="true">←</span>
                                            Go back
                                        </button>
                                        <button
                                            className="download-success-share"
                                            type="button"
                                            onClick={() =>
                                                void shareDownloadedPDF()
                                            }
                                            disabled={
                                                sharing || !downloadedFile
                                            }
                                        >
                                            <svg
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                aria-hidden="true"
                                            >
                                                <circle
                                                    cx="18"
                                                    cy="5"
                                                    r="2.5"
                                                />
                                                <circle
                                                    cx="6"
                                                    cy="12"
                                                    r="2.5"
                                                />
                                                <circle
                                                    cx="18"
                                                    cy="19"
                                                    r="2.5"
                                                />
                                                <path d="m8.2 10.7 7.6-4.4m-7.6 7 7.6 4.4" />
                                            </svg>
                                            {sharing
                                                ? "Opening share…"
                                                : "Share PDF"}
                                        </button>
                                    </div>
                                    {shareError && (
                                        <p
                                            className="download-success-share-error"
                                            role="alert"
                                        >
                                            {shareError}
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                        {error && (
                            <div className="error-message" role="alert">
                                {error}
                            </div>
                        )}
                    </main>
                )}

                {pdfLoading && (
                    <div
                        className={`pdf-opening-overlay${pdfOpeningFinishing ? " is-finishing" : ""}`}
                        role="status"
                        aria-live="polite"
                    >
                        <div className="pdf-opening-content">
                            <div className="pdf-opening-art" aria-hidden="true">
                                <div className="pdf-opening-back-page" />
                                <div className="pdf-opening-front-page">
                                    <span />
                                    <span />
                                    <span />
                                    <div className="pdf-opening-scan" />
                                </div>
                            </div>
                            <h2>Opening your PDF…</h2>
                            <p>
                                {pdfOpeningProgress?.phase === "reading"
                                    ? "Reading your PDF in this browser"
                                    : pdfOpeningProgress?.phase === "preparing"
                                      ? `Preparing page ${pdfOpeningProgress.completedPages} of ${pdfOpeningProgress.totalPages}`
                                      : "Preparing the preview in your browser"}
                            </p>
                            {pdfOpeningProgress?.phase !== "opening" &&
                                pdfOpeningProgress && (
                                    <div
                                        className="pdf-opening-progress"
                                        role="progressbar"
                                        aria-label={
                                            pdfOpeningProgress.phase ===
                                            "reading"
                                                ? "Reading PDF"
                                                : "Preparing pages"
                                        }
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={pdfOpenPercent(
                                            pdfOpeningProgress,
                                        )}
                                    >
                                        <span
                                            style={{
                                                width: `${pdfOpenPercent(pdfOpeningProgress)}%`,
                                            }}
                                        />
                                    </div>
                                )}
                        </div>
                    </div>
                )}

                <input
                    ref={pdfInputRef}
                    className="visually-hidden"
                    type="file"
                    accept=".pdf,application/pdf"
                    aria-label="Choose a PDF"
                    onChange={onPDFChange}
                />
                <input
                    ref={signatureInputRef}
                    className="visually-hidden"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label="Choose a signature image"
                    onChange={onSignatureChange}
                />
                {signatureToolsOpen && (
                    <dialog
                        ref={signatureToolsRef}
                        className="signature-tools-dialog"
                        aria-labelledby="signature-tools-title"
                        onClose={() =>
                            setSignatureDialog((current) =>
                                current === "chooser" ? null : current,
                            )
                        }
                        onClickCapture={(event) => {
                            if (signatureSwitchRef.current) {
                                event.preventDefault();
                                event.stopPropagation();
                            }
                        }}
                        onClick={(event) => {
                            if (event.target === event.currentTarget) {
                                event.currentTarget.close();
                            }
                        }}
                    >
                        <div className="signature-tools-heading">
                            <div>
                                <span className="editor-eyebrow">SIGNATURE</span>
                                <h2 id="signature-tools-title">
                                    Add your signature
                                </h2>
                            </div>
                            <button
                                className="signature-tools-close"
                                type="button"
                                aria-label="Close signature tools"
                                onClick={() => signatureToolsRef.current?.close()}
                            >
                                ×
                            </button>
                        </div>
                        <p>Choose a method, then place it on the page.</p>
                        <div className="signature-methods">
                            <button
                                className="primary-button"
                                type="button"
                                onClick={() => {
                                    signatureToolsRef.current?.close();
                                    signatureInputRef.current?.click();
                                }}
                                disabled={signatureLoading}
                            >
                                {signatureLoading ? "Opening…" : "Upload image"}
                            </button>
                            <button
                                className="secondary-button"
                                type="button"
                                data-signature-method="draw"
                                onClick={(event) =>
                                    void switchSignatureTool(
                                        "draw",
                                        event.currentTarget,
                                    )
                                }
                                disabled={signatureLoading}
                            >
                                Draw
                            </button>
                            <button
                                className="secondary-button"
                                type="button"
                                data-signature-method="type"
                                onClick={(event) =>
                                    void switchSignatureTool(
                                        "type",
                                        event.currentTarget,
                                    )
                                }
                                disabled={signatureLoading}
                            >
                                Type name
                            </button>
                        </div>
                        {signature && (
                            <div
                                className="signature-chip"
                                onBlur={(event) => {
                                    if (!event.currentTarget.contains(event.relatedTarget)) {
                                        setSignatureChipSelected(false);
                                    }
                                }}
                            >
                                <button
                                    className="signature-chip-preview"
                                    type="button"
                                    aria-label="Show signature removal option"
                                    aria-expanded={signatureChipSelected}
                                    onClick={() => setSignatureChipSelected(true)}
                                >
                                    <img src={signature.url} alt="Your signature preview" />
                                </button>
                                {signatureChipSelected && (
                                    <button
                                        className="signature-chip-clear"
                                        type="button"
                                        aria-label="Clear signature"
                                        title="Clear signature"
                                        onClick={clearSignature}
                                    >
                                        <span aria-hidden="true">×</span>
                                    </button>
                                )}
                            </div>
                        )}
                        {signature && placements.length > 0 && (
                            <button
                                className="secondary-button add-another-signature"
                                type="button"
                                aria-pressed={addingAnotherSignature}
                                onClick={() => {
                                    setAddingAnotherSignature((current) => !current);
                                    setSelectedPlacementID(null);
                                    signatureToolsRef.current?.close();
                                }}
                            >
                                {addingAnotherSignature
                                    ? "Cancel adding"
                                    : "Add another signature"}
                            </button>
                        )}
                        {uploadedSignatureFile && (
                            <InkColorPicker
                                className="upload-color-picker"
                                value={uploadInkColor}
                                allowOriginal
                                disabled={signatureLoading}
                                onChange={(next) =>
                                    void addSignature(uploadedSignatureFile, {
                                        inkColor: next,
                                        recolorUpload: true,
                                    })
                                }
                            />
                        )}
                    </dialog>
                )}
                {signatureDialog === "draw" && (
                    <SignaturePad
                        onClose={(saved) => closeSignatureTool("draw", saved)}
                        initialDetails={
                            drawingDetails?.method === "draw"
                                ? drawingDetails.drawing
                                : undefined
                        }
                        onSave={(file, drawing) =>
                            addSignature(file, {
                                editDetails: { method: "draw", drawing },
                                replacePlacementID: editingPlacement?.id,
                            })
                        }
                    />
                )}
                {signatureDialog === "type" && (
                    <TypedSignature
                        onClose={(saved) => closeSignatureTool("type", saved)}
                        onSave={(file, typed) =>
                            addSignature(file, {
                                editDetails: { method: "type", typed },
                                replacePlacementID: editingPlacement?.id,
                            })
                        }
                        initialDetails={
                            typingDetails?.method === "type"
                                ? typingDetails.typed
                                : null
                        }
                    />
                )}
                {confirmBackOpen && (
                    <LeaveEditorDialog
                        onClose={() => setConfirmBackOpen(false)}
                        onConfirm={backToUpload}
                    />
                )}
            </div>
        </>
    );
};

export default Page;
