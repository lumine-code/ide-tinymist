const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  registerAdapter,
  resolveAdapterServer,
  serverContext,
} = require("./helpers/server-resolver");

describe("ide-tinymist server resolution through IDE", () => {
  let adapter, disposable, reportMissingServer;
  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-tinymist");
    reportMissingServer = jasmine.createSpy("report missing Tinymist");
    ({ adapter, disposable } = registerAdapter({ reportMissingServer }));
  });
  afterEach(async () => {
    disposable.dispose();
    lumine.config.unset("ide-tinymist.serverPath");
    await lumine.packages.deactivatePackage("ide-tinymist");
  });

  it("uses an explicit server without reading a damaged managed installation", async () => {
    lumine.config.set("ide-tinymist.serverPath", process.execPath);
    const getManagedServer = jasmine
      .createSpy("managed installation")
      .and.throwError("Damaged installation");
    const context = serverContext({ getManagedServer });
    expect(await resolveAdapterServer(adapter, context)).toEqual({
      command: process.execPath,
      args: ["lsp"],
      cwd: context.rootPath,
      transport: "stdio",
    });
    expect(getManagedServer).not.toHaveBeenCalled();
    expect(reportMissingServer).not.toHaveBeenCalled();
  });

  it("reports a damaged managed installation before falling back to discovery", async () => {
    const getManagedServer = jasmine
      .createSpy("managed installation")
      .and.throwError("Damaged installation");
    await expectAsync(
      resolveAdapterServer(adapter, serverContext({ getManagedServer })),
    ).toBeRejectedWithError("Damaged installation");
    expect(getManagedServer).toHaveBeenCalledTimes(1);
    expect(reportMissingServer).not.toHaveBeenCalled();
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

      expect(
        await resolveAdapterServer(
          adapter,
          serverContext({ rootPath, env, managedServer: managed }),
        ),
      ).toEqual({
        ...sharedLaunch,
        command: managed.binaryPath,
        version: managed.version,
      });
      expect(await resolveAdapterServer(adapter, serverContext({ rootPath, env }))).toEqual({
        ...sharedLaunch,
        command: discovered,
      });
      expect(reportMissingServer).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(discovered, { force: true });
      fs.rmdirSync(rootPath);
    }
  });

  it("reports the original install guidance when no native binary is available", async () => {
    const context = serverContext({ env: { PATH: "" } });
    expect(await resolveAdapterServer(adapter, context)).toBeNull();
    expect(reportMissingServer).toHaveBeenCalledOnceWith("ide-tinymist", {
      description:
        "Install [tinymist](https://github.com/Myriad-Dreamin/tinymist) and make sure it is on your PATH, or set its location in the ide-tinymist settings. The editor can also fetch it for you.",
    });
  });
});
