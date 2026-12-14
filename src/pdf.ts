import { PDFDocument, degrees } from "pdf-lib";
import type {
    PDFDocumentLoadingTask,
    PDFDocumentProxy,
    PDFPageProxy,
    PageViewport,
} from "pdfjs-dist";

export interface PreviewPage {
    page: PDFPageProxy;
    viewport: PageViewport;
}

export interface EditablePage {
    id: string;
    sourceIndex: number | null;
    width: number;
    height: number;
    preview?: PreviewPage;
}

export interface OpenPDF {
    fileName: string;
    bytes: ArrayBuffer;
    document: PDFDocumentProxy;
    loadingTask: PDFDocumentLoadingTask;
    pages: PreviewPage[];
}

export type PDFOpenProgress =
    | { phase: "reading"; loadedBytes: number; totalBytes: number }
    | { phase: "opening" }
    | { phase: "preparing"; completedPages: number; totalPages: number };

export interface SignatureImage {
    bytes: ArrayBuffer;
    url: string;
    width: number;
    height: number;
}

export interface Placement {
    pageIndex: number;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
}

export interface PlacedSignature {
    id: number;
    image: SignatureImage;
    placement: Placement;
}

let pdfJSPromise: Promise<typeof import("pdfjs-dist")> | undefined;

const loadPDFJS = () =>
    (pdfJSPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs").then(
        (pdfjs) => {
            pdfjs.GlobalWorkerOptions.workerSrc = process.env.pdfWorkerSrc!;
            return pdfjs;
        },
    ));

export const openPDF = async (
    file: File,
    onProgress?: (progress: PDFOpenProgress) => void,
): Promise<OpenPDF> => {
    onProgress?.({ phase: "reading", loadedBytes: 0, totalBytes: file.size });
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onprogress = (event) => {
            if (event.lengthComputable) {
                onProgress?.({
                    phase: "reading",
                    loadedBytes: event.loaded,
                    totalBytes: event.total,
                });
            }
        };
        reader.onload = () => {
            if (reader.result instanceof ArrayBuffer) resolve(reader.result);
            else reject(new Error("The PDF could not be read."));
        };
        reader.onerror = () =>
            reject(reader.error ?? new Error("The PDF could not be read."));
        reader.onabort = () =>
            reject(new Error("Reading the PDF was stopped."));
        reader.readAsArrayBuffer(file);
    });
    onProgress?.({ phase: "opening" });
    const pdfjs = await loadPDFJS();
    // PDF.js may transfer its input buffer to the worker. Keep the original for export.
    const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(bytes.slice(0)),
    });
    try {
        const document = await loadingTask.promise;
        const totalPages = document.numPages;
        const pages = new Array<PreviewPage>(totalPages);
        let nextPageIndex = 0;
        let completedPages = 0;
        const progressStep = Math.max(1, Math.ceil(totalPages / 100));
        onProgress?.({ phase: "preparing", completedPages, totalPages });
        await Promise.all(
            Array.from({ length: Math.min(8, totalPages) }, async () => {
                while (nextPageIndex < totalPages) {
                    const index = nextPageIndex++;
                    const page = await document.getPage(index + 1);
                    pages[index] = {
                        page,
                        viewport: page.getViewport({ scale: 1 }),
                    };
                    completedPages += 1;
                    if (
                        completedPages === totalPages ||
                        completedPages % progressStep === 0
                    ) {
                        onProgress?.({
                            phase: "preparing",
                            completedPages,
                            totalPages,
                        });
                    }
                }
            }),
        );
        return { fileName: file.name, bytes, document, loadingTask, pages };
    } catch (error) {
        await loadingTask.destroy();
        throw error;
    }
};

export const editablePages = (pdf: OpenPDF): EditablePage[] =>
    pdf.pages.map((preview, sourceIndex) => ({
        id: `original-${sourceIndex}`,
        sourceIndex,
        width: preview.viewport.width,
        height: preview.viewport.height,
        preview,
    }));

export const openSignature = async (
    file: File,
    inkColor?: string,
): Promise<SignatureImage> => {
    if (
        !["image/png", "image/jpeg", "image/webp"].includes(file.type) &&
        !(file.type === "" && /\.(png|jpe?g|webp)$/i.test(file.name))
    ) {
        throw new Error("Choose a PNG, JPG, or WebP image for your signature.");
    }

    const sourceURL = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = sourceURL;
        await image.decode();

        const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
        if (!longestSide) throw new Error("This image could not be opened.");
        const scale = Math.min(1, 2000 / longestSide);
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("This image could not be opened.");
        context.drawImage(image, 0, 0, width, height);
        if (inkColor) {
            const imageData = context.getImageData(0, 0, width, height);
            const pixels = imageData.data;
            const sampleStep = Math.max(1, Math.floor((width * height) / 4096));
            let transparentSamples = 0;
            let sampleCount = 0;
            for (let pixel = 0; pixel < width * height; pixel += sampleStep) {
                sampleCount += 1;
                if (pixels[pixel * 4 + 3]! < 250) transparentSamples += 1;
            }
            const transparent = transparentSamples > sampleCount * 0.01;
            const red = parseInt(inkColor.slice(1, 3), 16);
            const green = parseInt(inkColor.slice(3, 5), 16);
            const blue = parseInt(inkColor.slice(5, 7), 16);
            for (let index = 0; index < pixels.length; index += 4) {
                const alpha = pixels[index + 3]!;
                const luminance =
                    pixels[index]! * 0.2126 +
                    pixels[index + 1]! * 0.7152 +
                    pixels[index + 2]! * 0.0722;
                // White paper in an opaque upload becomes transparent. A
                // transparent image keeps its existing feathered edges.
                const opacity = transparent
                    ? alpha
                    : alpha * Math.max(0, Math.min(1, (245 - luminance) / 100));
                pixels[index] = red;
                pixels[index + 1] = green;
                pixels[index + 2] = blue;
                pixels[index + 3] = Math.round(opacity);
            }
            context.putImageData(imageData, 0, 0);
        }
        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/png"),
        );
        if (!blob) throw new Error("This image could not be opened.");

        return {
            bytes: await blob.arrayBuffer(),
            url: URL.createObjectURL(blob),
            width,
            height,
        };
    } finally {
        URL.revokeObjectURL(sourceURL);
    }
};

export const initialPlacement = (
    page: Pick<EditablePage, "width" | "height">,
    signature: SignatureImage,
    pageIndex = 0,
): Placement => {
    const width = Math.min(0.34, 240 / page.width);
    const height =
        (width * page.width * signature.height) / signature.width / page.height;
    return {
        pageIndex,
        x: 0.5 - width / 2,
        y: 0.72 - height / 2,
        width,
        height,
        rotation: 0,
    };
};

export const exportPDF = async (
    pdf: OpenPDF,
    pages: EditablePage[],
    placements: PlacedSignature[],
): Promise<Uint8Array> => {
    const document = await PDFDocument.load(pdf.bytes);
    const retained = new Set(
        pages.flatMap((page) =>
            page.sourceIndex === null ? [] : [page.sourceIndex],
        ),
    );
    // Delete from the end so source page indices stay stable. Inserting blanks
    // afterwards preserves the original document's retained page objects.
    for (let index = pdf.pages.length - 1; index >= 0; index -= 1) {
        if (!retained.has(index)) document.removePage(index);
    }
    pages.forEach((page, index) => {
        if (page.sourceIndex === null) {
            document.insertPage(index, [page.width, page.height]);
        }
    });

    const embeddedImages = new Map<
        SignatureImage,
        Awaited<ReturnType<typeof document.embedPng>>
    >();
    for (const { image: signature, placement } of placements) {
        let image = embeddedImages.get(signature);
        if (!image) {
            image = await document.embedPng(signature.bytes);
            embeddedImages.set(signature, image);
        }
        const page = document.getPage(placement.pageIndex);
        const editedPage = pages[placement.pageIndex]!;
        const left = placement.x * editedPage.width;
        const top = placement.y * editedPage.height;
        const imageWidth = placement.width * editedPage.width;
        const imageHeight = placement.height * editedPage.height;
        const centerX = left + imageWidth / 2;
        const centerY = top + imageHeight / 2;
        const angle = (placement.rotation * Math.PI) / 180;
        const rotatedPoint = (offsetX: number, offsetY: number) =>
            [
                centerX + offsetX * Math.cos(angle) - offsetY * Math.sin(angle),
                centerY + offsetX * Math.sin(angle) + offsetY * Math.cos(angle),
            ] as const;

        // Use the preview's transform, so placement also matches rotated/cropped PDFs.
        const pdfPoint = (x: number, y: number) =>
            editedPage.preview
                ? (editedPage.preview.viewport.convertToPdfPoint(x, y) as [
                      number,
                      number,
                  ])
                : ([x, editedPage.height - y] as [number, number]);
        const [bottomLeftX, bottomLeftY] = rotatedPoint(
            -imageWidth / 2,
            imageHeight / 2,
        );
        const [bottomRightX, bottomRightY] = rotatedPoint(
            imageWidth / 2,
            imageHeight / 2,
        );
        const [topLeftX, topLeftY] = rotatedPoint(
            -imageWidth / 2,
            -imageHeight / 2,
        );
        const [x, y] = pdfPoint(bottomLeftX, bottomLeftY);
        const [rightX, rightY] = pdfPoint(bottomRightX, bottomRightY);
        const [topX, topY] = pdfPoint(topLeftX, topLeftY);
        page.drawImage(image, {
            x,
            y,
            width: Math.hypot(rightX - x, rightY - y),
            height: Math.hypot(topX - x, topY - y),
            rotate: degrees(
                (Math.atan2(rightY - y, rightX - x) * 180) / Math.PI,
            ),
        });
    }

    return document.save();
};
