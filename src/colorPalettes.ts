export const colorPalettes = {
    current: {
        number: "01",
        name: "Current blue",
        direction: "The existing Ente Sign palette",
        colors: ["#7692FF", "#2A1D46", "#FBFDFF"],
    },
    photos: {
        number: "02",
        name: "Photos green",
        direction: "Fresh green inspired by Ente Photos",
        colors: ["#15945D", "#103D2D", "#F7FFF8"],
    },
    auth: {
        number: "03",
        name: "Auth violet",
        direction: "Soft violet inspired by Ente Auth",
        colors: ["#8462D0", "#2B1B4D", "#FCFAFF"],
    },
    golden: {
        number: "04",
        name: "Golden hour",
        direction: "Warm gold from the Ducky artwork",
        colors: ["#F3C86C", "#432D19", "#FFFDF8"],
    },
    red: {
        number: "05",
        name: "Signature red",
        direction: "Warm red with soft rose lighting",
        colors: ["#D13E4A", "#3F1B27", "#FFFBFA"],
    },
    electric: {
        number: "06",
        name: "Electric blue",
        direction: "Your reference blue · #076AE2",
        colors: ["#076AE2", "#FFE17B", "#092B58", "#F7FBFF"],
    },
    "plain-red": {
        number: "07",
        name: "Plain red",
        direction: "Solid red · #D13E4A",
        colors: ["#D13E4A", "#3F1B27", "#FFFBFA"],
    },
} as const;

export type ColorPalette = keyof typeof colorPalettes;

export const isColorPalette = (value: unknown): value is ColorPalette =>
    typeof value === "string" && Object.hasOwn(colorPalettes, value);
