import type { EditablePage } from "@/pdf";
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type PointerEvent,
    type ReactNode,
    type RefObject,
} from "react";

interface DocumentPreviewProps {
    pages: EditablePage[];
    pageIndex: number;
    onPageChange: (index: number) => void;
    header?: ReactNode;
    children: (page: EditablePage, index: number, scale: number) => ReactNode;
    footer: ReactNode;
}

interface PageSlotProps {
    page: EditablePage;
    index: number;
    pageCount: number;
    scale: number;
    viewport: { width: number; height: number };
    gutter: number;
    scrollRef: RefObject<HTMLDivElement | null>;
    children: DocumentPreviewProps["children"];
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;
const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value));

function PageSlot({
    page,
    index,
    pageCount,
    scale,
    viewport,
    gutter,
    scrollRef,
    children,
}: PageSlotProps) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const [nearViewport, setNearViewport] = useState(index === 0);

    useEffect(() => {
        const wrap = wrapRef.current;
        const scroll = scrollRef.current;
        if (!wrap || !scroll) return;
        if (!("IntersectionObserver" in window)) {
            setNearViewport(true);
            return;
        }
        const observer = new IntersectionObserver(
            ([entry]) => setNearViewport(Boolean(entry?.isIntersecting)),
            { root: scroll, rootMargin: "700px 0px" },
        );
        observer.observe(wrap);
        return () => observer.disconnect();
    }, [scrollRef]);

    const width = page.width * scale;
    const height = page.height * scale;

    return (
        <div
            ref={wrapRef}
            className="document-page-wrap"
            data-page-index={index}
            role="group"
            aria-label={`Page ${index + 1} of ${pageCount}`}
            style={{
                width: Math.max(viewport.width, width + gutter * 2),
                height: Math.max(
                    pageCount === 1 ? viewport.height : 0,
                    height + gutter * 2,
                ),
                padding: gutter,
            }}
        >
            {nearViewport ? (
                children(page, index, scale)
            ) : (
                <div
                    className="document-page"
                    style={{ width, height }}
                    aria-hidden="true"
                />
            )}
        </div>
    );
}

/** One scroll surface for the PDF, with navigation and zoom kept in view. */
export default function DocumentPreview({
    pages,
    pageIndex,
    onPageChange,
    header,
    children,
    footer,
}: DocumentPreviewProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const scrollbarRef = useRef<HTMLDivElement>(null);
    const thumbRef = useRef<HTMLDivElement>(null);
    const scrollbarDragRef = useRef<{ offset: number } | null>(null);
    const anchorRef = useRef<{
        pageIndex: number;
        x: number;
        y: number;
    } | null>(null);
    const previousPagesRef = useRef<EditablePage[] | null>(null);
    const pendingPageRef = useRef<number | null>(null);
    const reportedPageRef = useRef(pageIndex);
    const fitRequestedRef = useRef(false);
    const [viewport, setViewport] = useState({ width: 0, height: 0 });
    // null means automatic fit; a number is CSS pixels per PDF point.
    const [zoom, setZoom] = useState<number | null>(null);
    const [pageInput, setPageInput] = useState(String(pageIndex + 1));
    const cancelPageInputRef = useRef(false);
    const gutter = 8;

    useEffect(() => {
        setPageInput(String(pageIndex + 1));
    }, [pageIndex]);

    useEffect(() => {
        const scroll = scrollRef.current;
        if (!scroll) return;
        const measure = () =>
            setViewport({
                width: scroll.clientWidth,
                height: scroll.clientHeight,
            });
        const observer = new ResizeObserver(measure);
        observer.observe(scroll);
        measure();
        return () => observer.disconnect();
    }, []);

    // Use one stable fit scale while moving between differently sized pages.
    const largestWidth = Math.max(1, ...pages.map((page) => page.width));
    const largestHeight = Math.max(1, ...pages.map((page) => page.height));
    const fitScale = Math.max(
        0,
        Math.min(
            (viewport.width - gutter * 2) / largestWidth,
            (viewport.height - gutter * 2) / largestHeight,
        ),
    );
    const scale = zoom ?? fitScale;

    const pageWrap = (index: number) =>
        scrollRef.current?.querySelector<HTMLElement>(
            `.document-page-wrap[data-page-index="${index}"]`,
        );

    const scrollToPage = (index: number) => {
        const scroll = scrollRef.current;
        const wrap = pageWrap(index);
        if (!scroll || !wrap) return;
        scroll.scrollTo({
            top:
                scroll.scrollTop +
                wrap.getBoundingClientRect().top -
                scroll.getBoundingClientRect().top,
        });
    };

    const closestPage = () => {
        const scroll = scrollRef.current;
        if (!scroll) return 0;
        const center = scroll.getBoundingClientRect().top + scroll.clientHeight / 2;
        let closest = 0;
        let distance = Infinity;
        scroll.querySelectorAll<HTMLElement>(".document-page-wrap").forEach((wrap) => {
            const rect = wrap.getBoundingClientRect();
            const nextDistance = Math.abs((rect.top + rect.bottom) / 2 - center);
            if (nextDistance < distance) {
                distance = nextDistance;
                closest = Number(wrap.dataset.pageIndex);
            }
        });
        return closest;
    };

    const syncScrollbar = () => {
        const scroll = scrollRef.current;
        const track = scrollbarRef.current;
        const thumb = thumbRef.current;
        if (!scroll || !track || !thumb) return;
        const maxScroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
        const thumbHeight = Math.min(
            track.clientHeight,
            Math.max(
                42,
                (track.clientHeight * scroll.clientHeight) /
                    Math.max(scroll.scrollHeight, 1),
            ),
        );
        const thumbTop =
            maxScroll > 0
                ? (scroll.scrollTop / maxScroll) *
                  (track.clientHeight - thumbHeight)
                : 0;
        thumb.style.height = `${thumbHeight}px`;
        thumb.style.transform = `translateY(${thumbTop}px)`;
        track.setAttribute("aria-valuemax", String(Math.round(maxScroll)));
        track.setAttribute(
            "aria-valuenow",
            String(Math.round(scroll.scrollTop)),
        );
    };

    const moveScrollbar = (pointerY: number, offset: number) => {
        const scroll = scrollRef.current;
        const track = scrollbarRef.current;
        const thumb = thumbRef.current;
        if (!scroll || !track || !thumb) return;
        const travel = track.clientHeight - thumb.offsetHeight;
        const maxScroll = scroll.scrollHeight - scroll.clientHeight;
        if (travel <= 0 || maxScroll <= 0) return;
        const position =
            (pointerY - track.getBoundingClientRect().top - offset) / travel;
        scroll.scrollTop = clamp(position, 0, 1) * maxScroll;
        syncScrollbar();
    };

    const beginScrollbarDrag = (event: PointerEvent<HTMLDivElement>) => {
        const thumb = thumbRef.current;
        if (!thumb) return;
        const thumbBounds = thumb.getBoundingClientRect();
        const offset = thumb.contains(event.target as Node)
            ? event.clientY - thumbBounds.top
            : thumbBounds.height / 2;
        scrollbarDragRef.current = { offset };
        event.currentTarget.setPointerCapture(event.pointerId);
        moveScrollbar(event.clientY, offset);
    };

    useLayoutEffect(() => {
        syncScrollbar();
    }, [scale, pages, viewport]);

    const changeZoom = (delta: number) => {
        const scroll = scrollRef.current;
        const index = closestPage();
        const paper = pageWrap(index)?.querySelector<HTMLElement>(".document-page");
        if (!scroll || !paper || !scale) return;
        const bounds = scroll.getBoundingClientRect();
        const pageBounds = paper.getBoundingClientRect();
        // Retain the point at the center of the viewport when zooming.
        anchorRef.current = {
            pageIndex: index,
            x: clamp(
                (bounds.left + scroll.clientWidth / 2 - pageBounds.left) /
                    pageBounds.width,
                0,
                1,
            ),
            y: clamp(
                (bounds.top + scroll.clientHeight / 2 - pageBounds.top) /
                    pageBounds.height,
                0,
                1,
            ),
        };
        setZoom(
            clamp(Math.round((scale + delta) * 100) / 100, MIN_ZOOM, MAX_ZOOM),
        );
    };

    const fitToPage = () => {
        anchorRef.current = null;
        fitRequestedRef.current = true;
        setZoom(null);
        if (zoom === null) scrollToPage(pageIndex);
    };

    useLayoutEffect(() => {
        if (previousPagesRef.current === pages) return;
        previousPagesRef.current = pages;
        reportedPageRef.current = pageIndex;
        anchorRef.current = null;
        const target = Math.min(pageIndex, pages.length - 1);
        if (scale > 0) scrollToPage(target);
        else pendingPageRef.current = target;
    }, [pages, pageIndex]);

    useLayoutEffect(() => {
        const scroll = scrollRef.current;
        if (!scroll) return;
        if (pendingPageRef.current !== null && scale > 0) {
            scrollToPage(pendingPageRef.current);
            pendingPageRef.current = null;
            return;
        }
        if (fitRequestedRef.current) {
            fitRequestedRef.current = false;
            scrollToPage(pageIndex);
            return;
        }
        const anchor = anchorRef.current;
        if (!anchor) return;
        const paper = pageWrap(anchor.pageIndex)?.querySelector<HTMLElement>(
            ".document-page",
        );
        if (!paper || !anchor) return;
        const bounds = scroll.getBoundingClientRect();
        const pageBounds = paper.getBoundingClientRect();
        scroll.scrollLeft +=
            pageBounds.left -
            bounds.left +
            anchor.x * pageBounds.width -
            scroll.clientWidth / 2;
        scroll.scrollTop +=
            pageBounds.top -
            bounds.top +
            anchor.y * pageBounds.height -
            scroll.clientHeight / 2;
        anchorRef.current = null;
    }, [scale, zoom]);

    const navigate = (index: number) => {
        reportedPageRef.current = index;
        setPageInput(String(index + 1));
        onPageChange(index);
        scrollToPage(index);
    };

    const commitPageInput = () => {
        if (cancelPageInputRef.current) {
            cancelPageInputRef.current = false;
            return;
        }
        if (!/^\d+$/.test(pageInput) || pages.length === 0) {
            setPageInput(String(pageIndex + 1));
            return;
        }
        navigate(clamp(Number(pageInput) - 1, 0, pages.length - 1));
    };

    return (
        <section
            className={`editor-preview${viewport.width < 520 ? " is-compact" : ""}`}
            aria-label="PDF preview"
        >
            <div className="preview-header">
                {header ?? (
                    <span className="preview-label">DOCUMENT PREVIEW</span>
                )}
                <div
                    className="page-controls"
                    role="group"
                    aria-label="Page navigation"
                >
                    <button
                        type="button"
                        aria-label="Previous page"
                        disabled={pageIndex === 0}
                        onClick={() => navigate(pageIndex - 1)}
                    >
                        ←
                    </button>
                    <span
                        className="page-position"
                        aria-label={`Page ${pageIndex + 1} of ${pages.length}`}
                    >
                        <input
                            className="page-number-input"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            aria-label={`Go to page, 1 to ${pages.length}`}
                            value={pageInput}
                            style={{ width: `${Math.max(2, String(pages.length).length)}ch` }}
                            onChange={(event) =>
                                setPageInput(event.target.value.replace(/\D/g, ""))
                            }
                            onFocus={(event) => event.currentTarget.select()}
                            onBlur={commitPageInput}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    event.currentTarget.blur();
                                } else if (event.key === "Escape") {
                                    cancelPageInputRef.current = true;
                                    setPageInput(String(pageIndex + 1));
                                    event.currentTarget.blur();
                                }
                            }}
                        />
                        {' / '}{pages.length}
                    </span>
                    <button
                        type="button"
                        aria-label="Next page"
                        disabled={pageIndex === pages.length - 1}
                        onClick={() => navigate(pageIndex + 1)}
                    >
                        →
                    </button>
                </div>
                <div
                    className="zoom-controls"
                    role="group"
                    aria-label="Zoom controls"
                >
                    <button
                        type="button"
                        aria-label="Zoom out"
                        title="Zoom out"
                        disabled={!scale || scale <= MIN_ZOOM}
                        onClick={() => changeZoom(-0.25)}
                    >
                        −
                    </button>
                    <output aria-label="Zoom level" aria-live="polite">
                        {Math.round(scale * 100)}%
                    </output>
                    <button
                        type="button"
                        aria-label="Zoom in"
                        title="Zoom in"
                        disabled={!scale || scale >= MAX_ZOOM}
                        onClick={() => changeZoom(0.25)}
                    >
                        +
                    </button>
                    <button
                        className="fit-page-button"
                        type="button"
                        aria-pressed={zoom === null}
                        onClick={fitToPage}
                    >
                        Fit to Page
                    </button>
                </div>
            </div>
            <div className="page-scroll-region">
                <div
                    ref={scrollRef}
                    className="pages"
                    aria-label="Document page area"
                    tabIndex={0}
                    onScroll={() => {
                        syncScrollbar();
                        const index = closestPage();
                        if (index === reportedPageRef.current) return;
                        reportedPageRef.current = index;
                        onPageChange(index);
                    }}
                >
                    {pages.map((page, index) => (
                        <PageSlot
                            key={page.id}
                            page={page}
                            index={index}
                            pageCount={pages.length}
                            scale={scale}
                            viewport={viewport}
                            gutter={gutter}
                            scrollRef={scrollRef}
                        >
                            {children}
                        </PageSlot>
                    ))}
                </div>
                {pages.length > 1 && (
                    <div
                        ref={scrollbarRef}
                        className="page-scrollbar"
                        role="scrollbar"
                        aria-label="Scroll PDF pages"
                        aria-orientation="vertical"
                        aria-valuemin={0}
                        aria-valuemax={0}
                        aria-valuenow={0}
                        tabIndex={0}
                        onPointerDown={beginScrollbarDrag}
                        onPointerMove={(event) => {
                            if (!scrollbarDragRef.current) return;
                            event.preventDefault();
                            moveScrollbar(
                                event.clientY,
                                scrollbarDragRef.current.offset,
                            );
                        }}
                        onPointerUp={() => {
                            scrollbarDragRef.current = null;
                        }}
                        onPointerCancel={() => {
                            scrollbarDragRef.current = null;
                        }}
                        onKeyDown={(event) => {
                            const scroll = scrollRef.current;
                            if (!scroll) return;
                            const step = scroll.clientHeight * 0.8;
                            const delta: Record<string, number> = {
                                ArrowUp: -48,
                                ArrowDown: 48,
                                PageUp: -step,
                                PageDown: step,
                                Home: -scroll.scrollHeight,
                                End: scroll.scrollHeight,
                            };
                            if (!(event.key in delta)) return;
                            event.preventDefault();
                            scroll.scrollTop += delta[event.key]!;
                        }}
                    >
                        <div ref={thumbRef} className="page-scrollbar-thumb" />
                    </div>
                )}
            </div>
            {footer}
        </section>
    );
}
