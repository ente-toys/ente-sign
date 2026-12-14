import type { ShowcaseDocumentDetails } from "./showcaseDocuments";

const Lines = ({
    x = 38,
    y,
    width = 314,
    lengths,
    gap = 14,
}: {
    x?: number;
    y: number;
    width?: number;
    lengths: number[];
    gap?: number;
}) => (
    <g>
        {lengths.map((length, index) => (
            <rect
                className="showcase-document-line"
                key={index}
                x={x}
                y={y + index * gap}
                width={(width * length) / 100}
                height="5"
                rx="2.5"
            />
        ))}
    </g>
);

const Contract = () => (
    <>
        <text
            className="showcase-document-label"
            x="195"
            y="46"
            textAnchor="middle"
        >
            GENERAL AGREEMENT
        </text>
        <text
            className="showcase-document-title"
            x="195"
            y="85"
            textAnchor="middle"
            fontSize="32"
        >
            CONTRACT
        </text>
        <path className="showcase-document-rule" d="M38 107H352" />
        <text className="showcase-document-label" x="38" y="137">
            PARTY A
        </text>
        <text className="showcase-document-label" x="212" y="137">
            PARTY B
        </text>
        <Lines y={148} width={130} lengths={[100]} />
        <Lines x={212} y={148} width={140} lengths={[100]} />
        <Lines y={188} lengths={[100, 100, 100, 80]} />
        <Lines y={264} lengths={[100, 100, 100, 91]} />
        <Lines y={340} lengths={[100, 100, 72]} />
        <g className="showcase-document-seal" transform="translate(79 434)">
            <circle r="30" />
            <circle r="26" />
            <circle r="21" />
        </g>
    </>
);

const OfferLetter = () => (
    <>
        <g className="showcase-document-emblem" transform="translate(38 35)">
            <rect width="25" height="25" rx="7" />
            <path d="M7 8H18M7 13H15M7 18H18" />
        </g>
        <text className="showcase-document-label" x="76" y="51">
            PEOPLE &amp; CULTURE
        </text>
        <path className="showcase-document-rule" d="M38 78H352" />
        <text className="showcase-document-title" x="38" y="116" fontSize="28">
            OFFER LETTER
        </text>
        <text className="showcase-document-label" x="38" y="150">
            PREPARED FOR
        </text>
        <Lines y={162} width={178} lengths={[100, 73]} gap={12} />
        <Lines y={208} lengths={[100, 100, 86]} />
        <rect
            className="showcase-document-panel"
            x="38"
            y="264"
            width="314"
            height="80"
            rx="8"
        />
        <path className="showcase-document-rule" d="M206 280V328" />
        <text className="showcase-document-label" x="52" y="286">
            POSITION
        </text>
        <text className="showcase-document-label" x="222" y="286">
            START DATE
        </text>
        <Lines x={52} y={300} width={132} lengths={[100, 72]} gap={12} />
        <Lines x={222} y={300} width={113} lengths={[100, 61]} gap={12} />
        <Lines y={363} lengths={[100, 72]} />
        <text className="showcase-document-label" x="38" y="435">
            ACCEPTANCE
        </text>
        <Lines y={448} width={110} lengths={[100]} />
    </>
);

const RentalAgreement = () => (
    <>
        <text className="showcase-document-label" x="38" y="44">
            RESIDENTIAL LEASE
        </text>
        <text className="showcase-document-title" x="38" y="77" fontSize="23">
            RENTAL AGREEMENT
        </text>
        <path className="showcase-document-rule" d="M38 95H352" />
        <rect
            className="showcase-document-panel"
            x="38"
            y="113"
            width="314"
            height="55"
            rx="6"
        />
        <path
            className="showcase-property-icon"
            d="M52 138L65 127L78 138M56 136V153H74V136M63 153V144H68V153"
        />
        <text className="showcase-document-label" x="91" y="131">
            PROPERTY DETAILS
        </text>
        <Lines x={91} y={143} width={239} lengths={[100]} />
        <text className="showcase-document-label" x="38" y="193">
            TENANT
        </text>
        <text className="showcase-document-label" x="212" y="193">
            OWNER
        </text>
        <Lines y={203} width={128} lengths={[100]} />
        <Lines x={212} y={203} width={140} lengths={[100]} />
        {[233, 288, 343].map((y, index) => (
            <g key={y}>
                <text className="showcase-clause-number" x="38" y={y + 5}>
                    0{index + 1}
                </text>
                <Lines
                    x={66}
                    y={y}
                    width={286}
                    lengths={[100, 100, index === 1 ? 91 : 73]}
                    gap={12}
                />
            </g>
        ))}
        <rect
            className="showcase-document-panel"
            x="38"
            y="414"
            width="111"
            height="42"
            rx="3"
        />
        <text
            className="showcase-document-label"
            x="93.5"
            y="432"
            textAnchor="middle"
        >
            RESIDENTIAL
        </text>
        <text
            className="showcase-document-label"
            x="93.5"
            y="447"
            textAnchor="middle"
        >
            LEASE
        </text>
    </>
);

const ShowcaseDocument = ({
    document,
}: {
    document: ShowcaseDocumentDetails;
}) => (
    <svg
        className="showcase-document-art"
        viewBox="0 0 390 520"
        aria-hidden="true"
    >
        {document.kind === "contract" && <Contract />}
        {document.kind === "offer" && <OfferLetter />}
        {document.kind === "rental" && <RentalAgreement />}
        <path className="showcase-signature-rule" d="M191 432H348" />
        <g transform="translate(-32 -77) scale(1.18)">
            <text
                className="showcase-signature-text"
                x="191"
                y="423"
                textLength="132"
                lengthAdjust="spacingAndGlyphs"
                style={{
                    fontFamily: document.fontFamily,
                    fontSize: document.fontSize,
                }}
            >
                {document.signature}
            </text>
        </g>
        <text className="showcase-document-label" x="193" y="457">
            SIGNATURE
        </text>
    </svg>
);

export { ShowcaseDocument };
