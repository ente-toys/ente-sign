const documents = [
    {
        kind: "contract",
        title: "CONTRACT",
        signature: "Izumi Nakame",
        fontFamily: '"Herr Von Muellerhoff", cursive',
        fontSize: 44,
    },
    {
        kind: "offer",
        title: "OFFER LETTER",
        signature: "Alex Raphael",
        fontFamily: '"Allura", cursive',
        fontSize: 34,
    },
    {
        kind: "rental",
        title: "RENTAL AGREEMENT",
        signature: "M. Vale",
        fontFamily: '"Pinyon Script", cursive',
        fontSize: 36,
    },
] as const;

type ShowcaseDocumentDetails = (typeof documents)[number];

export { documents };
export type { ShowcaseDocumentDetails };
