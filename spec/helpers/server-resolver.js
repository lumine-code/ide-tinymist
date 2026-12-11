const path = require("node:path");
const { createServerResolver, resolveAdapterServer } = require(
  path.join(lumine.packages.resolvePackagePath("ide"), "lib", "server-resolver"),
);

const resolver = createServerResolver();
exports.resolveAdapterServer = resolveAdapterServer;
exports.serverContext = ({ managedServer = null, getManagedServer, ...overrides } = {}) => ({
  rootPath: __dirname,
  resolver,
  getManagedServer: getManagedServer ?? (() => managedServer),
  ...overrides,
});

exports.registerAdapter = ({ reportMissingServer } = {}) => {
  let adapter;
  const { mainModule } = lumine.packages.getActivePackage("ide-tinymist");
  const disposable = mainModule.consumeIde({
    registerAdapter(registered) {
      adapter = registered;
      return { dispose() {} };
    },
    reportMissingServer,
  });
  return { adapter, disposable };
};

exports.findOnPath = async (name, env = process.env, platform = process.platform) => {
  const [executable] = await resolver.findExecutables(name, { env, platform });
  return executable ?? null;
};
