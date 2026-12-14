import { colorPalettes, type ColorPalette } from "@/colorPalettes";
import Head from "next/head";

const ColorPreview = ({ palette }: { palette: ColorPalette }) => {
    const option = colorPalettes[palette];
    const href = `/?design=meadow&palette=${palette}`;

    return (
        <article className="compare-card">
            <a
                className="compare-preview"
                href={href}
                aria-label={`Open ${option.name} full size`}
            >
                <img
                    src={`/palette-${palette}.png`}
                    alt={`${option.name} Ente Sign landing page`}
                    loading="lazy"
                />
            </a>
            <div className="compare-card-info">
                <div className="compare-card-title">
                    <span className="compare-number">{option.number}</span>
                    <div>
                        <h2>{option.name}</h2>
                        <p>{option.direction}</p>
                    </div>
                </div>
                <div className="compare-swatches" aria-label={`${option.name} colors`}>
                    {option.colors.map((color) => (
                        <span
                            key={color}
                            style={{ background: color }}
                            title={color}
                        />
                    ))}
                </div>
                <a className="compare-open" href={href}>
                    Open full size <span aria-hidden="true">↗</span>
                </a>
            </div>
        </article>
    );
};

const ColorsPage = () => (
    <>
        <Head>
            <title>Ente Sign color variations</title>
            <meta
                name="viewport"
                content="width=device-width, initial-scale=1"
            />
            <meta
                name="description"
                content="Compare seven color palettes on the Ente Sign landing page."
            />
        </Head>
        <main className="compare-page color-compare-page">
            <header className="compare-header">
                <a className="compare-brand" href="/?design=meadow">
                    ente<span>sign.</span>
                </a>
                <a className="compare-original" href="/?design=meadow">
                    Current landing page ↗
                </a>
            </header>
            <div className="compare-intro">
                <span className="compare-eyebrow">ENTE SIGN / COLOR STUDIES</span>
                <h1>Same page. Seven color directions.</h1>
                <p>
                    Compare the current blue with six color alternatives.
                    Layout, fonts, and signing behavior are the same in every
                    option.
                </p>
            </div>
            <section className="compare-grid" aria-label="Ente Sign color variations">
                {(Object.keys(colorPalettes) as ColorPalette[]).map((palette) => (
                    <ColorPreview palette={palette} key={palette} />
                ))}
            </section>
        </main>
    </>
);

export default ColorsPage;
