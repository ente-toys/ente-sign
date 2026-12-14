const crypto = require("node:crypto");
const fs = require("node:fs");

const workerSource = fs.readFileSync(
    require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
);
const workerHash = crypto
    .createHash("sha256")
    .update(workerSource)
    .digest("hex")
    .slice(0, 8);
const workerAssetName = `static/media/pdf.worker.min.${workerHash}.mjs`;

class EmitPDFWorkerPlugin {
    apply(compiler) {
        compiler.hooks.thisCompilation.tap(
            "EmitPDFWorkerPlugin",
            (compilation) => {
                compilation.hooks.processAssets.tap(
                    {
                        name: "EmitPDFWorkerPlugin",
                        stage: compiler.webpack.Compilation
                            .PROCESS_ASSETS_STAGE_ADDITIONAL,
                    },
                    () => {
                        compilation.emitAsset(
                            workerAssetName,
                            new compiler.webpack.sources.RawSource(
                                workerSource,
                            ),
                        );
                    },
                );
            },
        );
    }
}

module.exports = {
    output: "export",
    devIndicators: false,
    env: {
        pdfWorkerSrc: `/_next/${workerAssetName}`,
    },
    transpilePackages: ["pdfjs-dist"],
    webpack: (config, { isServer }) => {
        if (!isServer) {
            config.resolve.fallback = { ...config.resolve.fallback, fs: false };
            config.plugins.push(new EmitPDFWorkerPlugin());
        }
        return config;
    },
};
