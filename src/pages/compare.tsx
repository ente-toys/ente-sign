import { designs, type DesignName } from "@/designs";
import Head from "next/head";
import { useEffect, useRef, useState } from "react";

const Preview = ({ name }: { name: DesignName }) => {
    const viewportRef = useRef<HTMLAnchorElement>(null);
    const [scale, setScale] = useState(0.5);
    const design = designs[name];

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const observer = new ResizeObserver(() =>
            setScale(viewport.clientWidth / 1440),
        );
        observer.observe(viewport);
        return () => observer.disconnect();
    }, []);

    return (
        <article className="compare-card">
            <a
                className="compare-preview"
                href={`/?design=${name}`}
                aria-label={`Open ${design.name} full size`}
                ref={viewportRef}
            >
                <iframe
                    title={`${design.name} preview`}
                    src={`/?design=${name}`}
                    loading="lazy"
                    tabIndex={-1}
                    aria-hidden="true"
                    style={{ transform: `scale(${scale})` }}
                />
            </a>
            <div className="compare-card-info">
                <div className="compare-card-title">
                    <span className="compare-number">{design.number}</span>
                    <div>
                        <h2>{design.name}</h2>
                        <p>{design.direction}</p>
                    </div>
                </div>
                <div className="compare-swatches" aria-label="Color palette">
                    {design.colors.map((color) => (
                        <span
                            key={color}
                            style={{ background: color }}
                            title={color}
                        />
                    ))}
                </div>
                <a className="compare-open" href={`/?design=${name}`}>
                    Open design <span aria-hidden="true">↗</span>
                </a>
            </div>
        </article>
    );
};

const ComparePage = () => (
    <>
        <Head>
            <title>Compare Ente Sign designs</title>
            <meta
                name="viewport"
                content="width=device-width, initial-scale=1"
            />
            <meta
                name="description"
                content="Compare four visual directions for Ente Sign."
            />
        </Head>
        <main className="compare-page">
            <header className="compare-header">
                <a
                    className="compare-brand"
                    href="/"
                    aria-label="Ente Sign home"
                >
                    ente<span>sign.</span>
                </a>
                <a className="compare-original" href="/">
                    Original design ↗
                </a>
            </header>
            <div className="compare-intro">
                <span className="compare-eyebrow">
                    ENTE SIGN / DESIGN EXPLORATIONS
                </span>
                <h1>Four ways to make it yours.</h1>
                <p>
                    The same PDF signing page in four color and font directions.
                    Open any design to see it at full size and try the upload
                    flow.
                </p>
            </div>
            <section className="compare-grid" aria-label="Website variations">
                {(Object.keys(designs) as DesignName[]).map((name) => (
                    <Preview name={name} key={name} />
                ))}
            </section>
        </main>
    </>
);

export default ComparePage;
