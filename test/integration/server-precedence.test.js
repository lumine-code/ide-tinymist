const { describe, beforeEach, mock, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  registerAdapter,
  resolveAdapterServer,
  serverContext,
} = require("../../spec/helpers/server-resolver");

describe("ide-tinymist server resolution through IDE", () => {
  let adapter, disposable, reportMissingServer;
  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-tinymist");
    reportMissingServer = mock.fn();
    ({ adapter, disposable } = registerAdapter({ reportMissingServer }));
  });
  afterEach(async () => {
    disposable.dispose();
    lumine.config.unset("ide-tinymist.serverPath");
    await lumine.packages.deactivatePackage("ide-tinymist");
  });

  it("uses an explicit server without reading a damaged managed installation", async () => {
    lumine.config.set("ide-tinymist.serverPath", process.execPath);
    const getManagedServer = mock.fn(() => {
      throw new Error("Damaged installation");
    });
    const context = serverContext({ getManagedServer });
    assert.deepEqual(await resolveAdapterServer(adapter, context), {
      command: process.execPath,
      args: ["lsp"],
      cwd: context.rootPath,
      transport: "stdio",
    });
    assert.equal(getManagedServer.mock.callCount(), 0);
    assert.equal(reportMissingServer.mock.callCount(), 0);
  });

  it("reports a damaged managed installation before falling back to discovery", async () => {
    const getManagedServer = mock.fn(() => {
      throw new Error("Damaged installation");
    });
    await assert.rejects(resolveAdapterServer(adapter, serverContext({ getManagedServer })), {
      message: "Damaged installation",
    });
    assert.equal(getManagedServer.mock.callCount(), 1);
    assert.equal(reportMissingServer.mock.callCount(), 0);
  });

  it("prefers the managed binary to the project environment's PATH", async () => {
    const rootPath = fs.mkdtempSync(path.join(os.tmpdir(), "tinymist-resolution-"));
    const discovered = path.join(
      rootPath,
      process.platform === "win32" ? "tinymist.exe" : "tinymist",
    );
    try {
      fs.writeFileSync(discovered, "Path candidate", { mode: 0o755 });
      const env = { PATH: "." };
      const managed = { binaryPath: process.execPath, version: "0.15.12" };
      const sharedLaunch = { args: ["lsp"], cwd: rootPath, transport: "stdio" };

      assert.deepEqual(
        await resolveAdapterServer(
          adapter,
          serverContext({ rootPath, env, managedServer: managed }),
        ),
        {
          ...sharedLaunch,
          command: managed.binaryPath,
          version: managed.version,
        },
      );
      assert.deepEqual(await resolveAdapterServer(adapter, serverContext({ rootPath, env })), {
        ...sharedLaunch,
        command: discovered,
      });
      assert.equal(reportMissingServer.mock.callCount(), 0);
    } finally {
      fs.rmSync(discovered, { force: true });
      fs.rmdirSync(rootPath);
    }
  });

  it("reports the original install guidance when no native binary is available", async () => {
    const context = serverContext({ env: { PATH: "" } });
    assert.equal(await resolveAdapterServer(adapter, context), null);
    assert.deepEqual(
      reportMissingServer.mock.calls.map((call) => call.arguments),
      [
        [
          "ide-tinymist",
          {
            description:
              "Install [tinymist](https://github.com/Myriad-Dreamin/tinymist) and make sure it is on your PATH, or set its location in the ide-tinymist settings. The editor can also fetch it for you.",
          },
        ],
      ],
    );
  });
});
