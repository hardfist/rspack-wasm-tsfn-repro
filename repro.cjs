#!/usr/bin/env node

process.env.NAPI_RS_FORCE_WASI ??= "1";
process.env.RSPACK_LOADER_WORKER_THREADS ??= "1";
process.env.NODE_NO_WARNINGS ??= "1";

const fs = require("node:fs/promises");
const path = require("node:path");

const repoRoot = __dirname;
const sourceRoot = path.join(repoRoot, "normalCases");
const caseName = "cjs-tree-shaking/reexports-whole-plus-nested";
const tmpRoot = path.join(repoRoot, ".tmp");

function loadRspack() {
  if (process.env.RSPACK_PATH) {
    const rspackPath = path.resolve(process.env.RSPACK_PATH, "dist/index.js");
    return {
      source: rspackPath,
      module: require(rspackPath)
    };
  }

  return {
    source: "@rspack/core",
    module: require("@rspack/core")
  };
}

const { source: rspackSource, module: rspackModule } = loadRspack();
const { rspack, HotModuleReplacementPlugin } = rspackModule;

function parseArgs(argv) {
  const options = {
    iterations: 500,
    timeoutMs: 30_000,
    gcAfterClose: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      continue;
    } else if (arg === "--iterations") {
      options.iterations = Number(argv[++i]);
    } else if (arg === "--timeout-ms") {
      options.timeoutMs = Number(argv[++i]);
    } else if (arg === "--gc-after-close") {
      options.gcAfterClose = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function withTimeout(promise, timeoutMs, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
    })
  ]);
}

async function buildOnce(dist, options) {
  const compiler = rspack({
    context: sourceRoot,
    entry: `./${caseName}/`,
    target: "async-node",
    mode: "none",
    devtool: false,
    node: {
      __dirname: "mock",
      __filename: "mock"
    },
    output: {
      path: dist,
      filename: "bundle.js",
      pathinfo: "verbose",
      bundlerInfo: {
        force: false
      }
    },
    resolve: {
      modules: ["web_modules", "node_modules"],
      mainFields: ["webpack", "browser", "web", "browserify", "main"],
      aliasFields: ["browser"],
      extensions: [".webpack.js", ".web.js", ".js", ".json"]
    },
    resolveLoader: {
      modules: ["web_loaders", "web_modules", "node_loaders", "node_modules"],
      mainFields: ["webpackLoader", "webLoader", "loader", "main"],
      extensions: [".webpack-loader.js", ".web-loader.js", ".loader.js", ".js"]
    },
    module: {
      parser: {
        javascript: {
          requireAlias: true
        }
      }
    },
    optimization: {
      removeEmptyChunks: true,
      mergeDuplicateChunks: true,
      sideEffects: true,
      providedExports: true,
      usedExports: true,
      mangleExports: true,
      inlineExports: true,
      emitOnErrors: true,
      concatenateModules: false,
      innerGraph: true,
      moduleIds: "named",
      chunkIds: "named",
      minimize: false
    },
    experiments: {
      asyncWebAssembly: true
    },
    plugins: [new HotModuleReplacementPlugin()],
    infrastructureLogging: {
      level: "error"
    }
  });

  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      compiler.close(closeError => {
        if (error) {
          reject(error);
          return;
        }
        if (closeError) {
          reject(closeError);
          return;
        }
        if (!stats) {
          reject(new Error("compiler returned no stats"));
          return;
        }
        if (stats.hasErrors()) {
          reject(
            new Error(
              stats.toString({
                all: false,
                errors: true,
                errorDetails: true
              })
            )
          );
          return;
        }
        resolve();
      });
    });
  });
}

async function runIteration(iteration, options) {
  const dist = path.join(tmpRoot, `run-${Date.now()}-${process.pid}-${iteration}`);
  await fs.rm(dist, { recursive: true, force: true });
  await fs.mkdir(dist, { recursive: true });

  try {
    await withTimeout(buildOnce(dist, options), options.timeoutMs, "build");
  } finally {
    await fs.rm(dist, { recursive: true, force: true });
  }

  if (options.gcAfterClose) {
    global.gc?.();
    await new Promise(resolve => setImmediate(resolve));
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await fs.mkdir(tmpRoot, { recursive: true });
  process.stdout.write(`[rspack] source: ${rspackSource}\n`);

  for (let i = 1; i <= options.iterations; i++) {
    process.stdout.write(`[same-process] iteration ${i}/${options.iterations}\n`);
    await runIteration(i, options);
    process.stdout.write("single iteration passed\n");
  }

  process.stdout.write(
    `[same-process] finished ${options.iterations} iterations without failure\n`
  );
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
