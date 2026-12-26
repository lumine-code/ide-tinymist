const { describe, before, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { findOnPath, registerAdapter } = require("../../spec/helpers/server-resolver");
const { LiveLspClient, fileUri } = require("../../spec/helpers/live-lsp-client");

describe("ide-tinymist official server", () => {
  let serverPath;
  let adapter, client, disposable, rootPath;

  before(
    async () => {
      serverPath = process.env.TINYMIST_PATH || (await findOnPath("tinymist"));
    },
    { timeout: 30000 },
  );

  beforeEach(
    async () => {
      if (!serverPath) return;

      rootPath = fs.mkdtempSync(path.join(os.tmpdir(), "ide-tinymist-live-"));
      await lumine.packages.activatePackage("ide-tinymist");
      lumine.config.set("ide-tinymist.serverPath", serverPath);
      ({ adapter, disposable } = registerAdapter({ reportMissingServer() {} }));
      client = new LiveLspClient(adapter, rootPath);
    },
    { timeout: 30000 },
  );

  afterEach(
    async () => {
      if (!serverPath) return;
      await client.stop();
      disposable.dispose();
      lumine.config.unset("ide-tinymist.serverPath");
      await lumine.packages.deactivatePackage("ide-tinymist");
      fs.rmSync(rootPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
    { timeout: 30000 },
  );

  it(
    "serves diagnostics, completion, formatting and Typst structure",
    { timeout: 30000 },
    async (t) => {
      if (!serverPath) return t.skip("tinymist is unavailable");
      const { capabilities, serverInfo } = await client.start();
      assert.equal(serverInfo.name, "tinymist");
      if (process.env.TINYMIST_VERSION)
        assert.equal(serverInfo.version, process.env.TINYMIST_VERSION);
      else assert.match(serverInfo.version, /^\d+\.\d+\.\d+$/);
      assert.ok(capabilities.completionProvider.triggerCharacters.includes("#"));
      assert.ok(capabilities.signatureHelpProvider.triggerCharacters.includes("("));
      assert.equal(capabilities.codeLensProvider.resolveProvider, false);

      const uri = fileUri(path.join(rootPath, "main.typ"));
      client.open(uri, "#let double(x)=x*2\n= Heading\n#missing()\n#dou\n");
      const diagnostics = await client.waitFor(
        () =>
          client
            .messages("textDocument/publishDiagnostics")
            .find(({ params }) =>
              params.diagnostics.some(({ message }) => /unknown variable/.test(message)),
            )?.params.diagnostics,
        "unknown-variable diagnostics",
      );
      assert.equal(
        diagnostics.some(({ message }) => message.includes("missing")),
        true,
      );

      const completion = await client.request("textDocument/completion", {
        textDocument: { uri },
        position: { line: 3, character: 4 },
      });
      const items = Array.isArray(completion) ? completion : completion.items;
      assert.ok(items.map(({ label }) => label).includes("double"));

      const edits = await client.request("textDocument/formatting", {
        textDocument: { uri },
        options: { tabSize: 2, insertSpaces: true },
      });
      assert.equal(
        edits.some(({ newText }) => newText.includes(" = ")),
        true,
      );
      const symbols = await client.request("textDocument/documentSymbol", {
        textDocument: { uri },
      });
      assert.ok(
        ["double", "Heading"].every((expected) =>
          symbols.map(({ name }) => name).includes(expected),
        ),
      );
    },
  );
});
