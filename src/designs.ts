export const designs = {
    studio: {
        number: "01",
        name: "The Studio",
        direction: "Coral + editorial serif",
        colors: ["#f8eee8", "#d46956", "#3a2826"],
    },
    night: {
        number: "02",
        name: "After Dark",
        direction: "Charcoal + geometric type",
        colors: ["#1b211e", "#c7f45e", "#f3f6ec"],
    },
    blueprint: {
        number: "03",
        name: "Blueprint",
        direction: "Sky blue + modern italic",
        colors: ["#dceaff", "#2d5ddc", "#182a58"],
    },
    meadow: {
        number: "04",
        name: "Meadow",
        direction: "Original purple + handwritten type",
        colors: ["#987bdc", "#2a1d46", "#fbfdff"],
    },
} as const;

export type DesignName = keyof typeof designs;

export const isDesignName = (value: unknown): value is DesignName =>
    typeof value === "string" && Object.hasOwn(designs, value);
