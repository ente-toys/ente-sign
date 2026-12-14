import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { ShowcaseDocument } from "./ShowcaseDocument";
import { documents } from "./showcaseDocuments";

// Every document occupies one of these three visible places in the stack.
const positions = [
    { xPercent: -57, yPercent: -50, rotation: -6, scale: 1, paper: "#fffefa" },
    {
        xPercent: -44,
        yPercent: -46,
        rotation: 2,
        scale: 0.97,
        paper: "#e5ddcf",
    },
    {
        xPercent: -31,
        yPercent: -42,
        rotation: 9,
        scale: 0.94,
        paper: "#c4b7a2",
    },
] as const;
const switchInterval = 3;

const positionVars = (index: number) => {
    const position = positions[index]!;
    return {
        xPercent: position.xPercent,
        yPercent: position.yPercent,
        rotation: position.rotation,
        scale: position.scale,
        rotationX: 0,
        rotationY: 0,
        "--stack-paper": position.paper,
        "--page-lift": 0,
    };
};

const SigningShowcase = () => {
    const showcaseRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const showcase = showcaseRef.current;
        if (!showcase) return;
        const pages = Array.from(
            showcase.querySelectorAll<HTMLElement>(".showcase-page"),
        );
        const artwork = pages.map((page) =>
            page.querySelector(".showcase-document-art"),
        );
        const media = gsap.matchMedia();

        media.add(
            {
                reduced: "(prefers-reduced-motion: reduce)",
                motion: "(prefers-reduced-motion: no-preference)",
            },
            (context) => {
                pages.forEach((page, index) => {
                    gsap.set(page, {
                        ...positionVars(index),
                        x: 0,
                        y: 0,
                        zIndex: 3 - index,
                        transformOrigin: "50% 50%",
                    });
                    gsap.set(artwork[index]!, { opacity: index === 0 ? 1 : 0 });
                });
                if (context.conditions?.reduced) return;

                gsap.set(pages, { willChange: "transform" });
                const timeline = gsap.timeline({
                    delay: switchInterval,
                    repeat: -1,
                });
                // Include the resting time so switches stay three seconds apart
                // at the loop boundary as well as between individual documents.
                timeline.to(
                    {},
                    { duration: documents.length * switchInterval },
                    0,
                );

                pages.forEach((current, index) => {
                    const nextIndex = (index + 1) % pages.length;
                    const rearIndex = (index + 2) % pages.length;
                    const next = pages[nextIndex]!;
                    const rear = pages[rearIndex]!;
                    const at = index * switchInterval;
                    timeline
                        .set(current, { zIndex: 4 }, at)
                        .set(next, { zIndex: 3 }, at)
                        .set(rear, { zIndex: 2 }, at)
                        .to(
                            current,
                            {
                                yPercent: -54,
                                rotation: -9,
                                rotationX: 3,
                                rotationY: -3,
                                scale: 1.025,
                                "--page-lift": 1,
                                duration: 0.24,
                                ease: "power2.out",
                            },
                            at,
                        )
                        .to(
                            current,
                            {
                                xPercent: -66,
                                yPercent: -55,
                                rotation: -13,
                                rotationY: -7,
                                duration: 0.42,
                                ease: "power2.inOut",
                            },
                            at + 0.24,
                        )
                        .to(
                            artwork[index]!,
                            {
                                opacity: 0,
                                duration: 0.32,
                                ease: "power2.inOut",
                            },
                            at + 0.28,
                        )
                        .to(
                            next,
                            {
                                ...positionVars(0),
                                duration: 0.96,
                                ease: "power3.inOut",
                            },
                            at + 0.2,
                        )
                        .to(
                            artwork[nextIndex]!,
                            { opacity: 1, duration: 0.5, ease: "power2.out" },
                            at + 0.42,
                        )
                        .to(
                            rear,
                            {
                                ...positionVars(1),
                                duration: 0.85,
                                ease: "power2.inOut",
                            },
                            at + 0.3,
                        )
                        // The departing card tucks behind the other two, without
                        // making the paper transparent or adding a fourth layer.
                        .set(current, { zIndex: 1 }, at + 0.66)
                        .to(
                            current,
                            {
                                ...positionVars(2),
                                duration: 0.66,
                                ease: "power3.out",
                            },
                            at + 0.66,
                        );
                });

                const syncVisibility = () => {
                    timeline.paused(document.hidden);
                };
                document.addEventListener("visibilitychange", syncVisibility);
                syncVisibility();
                return () => {
                    document.removeEventListener(
                        "visibilitychange",
                        syncVisibility,
                    );
                };
            },
            showcase,
        );
        return () => media.revert();
    }, []);

    return (
        <div
            ref={showcaseRef}
            className="sign-showcase"
            role="img"
            aria-label="Three stacked signed documents: Contract, Offer Letter, and Rental Agreement"
        >
            <div className="showcase-scene" aria-hidden="true">
                {documents.map((document) => (
                    <div
                        className="showcase-page"
                        key={document.kind}
                        data-document={document.kind}
                    >
                        <ShowcaseDocument document={document} />
                    </div>
                ))}
            </div>
        </div>
    );
};

export default SigningShowcase;
