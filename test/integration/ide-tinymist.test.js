const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { registerAdapter } = require("../../spec/helpers/server-resolver");
const { assetFor } = require("../../lib/server");

describe("ide-tinymist managed release", () => {
  it("names the language server's asset, never the docs tool published beside it", () => {
    // The same release carries `tinymist-docs-tool-<target>` archives, so the
    // name is computed exactly rather than matched by prefix.
    assert.equal(
      assetFor({ platform: "win32", arch: "x64" }),
      "tinymist-x86_64-pc-windows-msvc.zip",
    );
    assert.equal(
      assetFor({ platform: "darwin", arch: "arm64" }),
      "tinymist-aarch64-apple-darwin.tar.gz",
    );
    assert.equal(
      assetFor({ platform: "linux", arch: "x64" }),
      "tinymist-x86_64-unknown-linux-gnu.tar.gz",
    );
    assert.equal(assetFor({ platform: "aix", arch: "ppc64" }), null);
    for (const platform of ["win32", "darwin", "linux"])
      assert.ok(!assetFor({ platform, arch: "x64" }).includes("docs-tool"));
  });
});

describe("ide-tinymist adapter", () => {
  let adapter;
  let disposable;

  beforeEach(async () => {
    // Applies the configSchema, so the defaults the adapter reads are the ones
    // the manifest declares rather than undefined.
    await lumine.packages.activatePackage("ide-tinymist");
    ({ adapter, disposable } = registerAdapter());
  });
  afterEach(async () => {
    disposable.dispose();
    await lumine.packages.deactivatePackage("ide-tinymist");
  });

  it("registers with the language-server service", () => {
    assert.equal(adapter.id, "ide-tinymist");
    assert.deepEqual(adapter.grammarScopes, ["source.typst"]);
    assert.deepEqual(adapter.settingsKeyPaths, ["ide-tinymist"]);
    assert.deepEqual(adapter.restartKeyPaths, [
      "ide-tinymist.serverPath",
      "ide-tinymist.fontPaths",
      "ide-tinymist.systemFonts",
      "ide-tinymist.lint.enabled",
      "ide-tinymist.lint.when",
      "ide-tinymist.completion.postfix",
      "ide-tinymist.completion.postfixUfcs",
      "ide-tinymist.completion.postfixUfcsLeft",
      "ide-tinymist.completion.postfixUfcsRight",
      "ide-tinymist.completion.symbol",
      "ide-tinymist.completion.triggerOnSnippetPlaceholders",
    ]);
  });

  it("answers each configuration item the server asks for by name", () => {
    // Tinymist requests every item twice, once under its own namespace and
    // once bare, and takes whichever answer is not null. Answering only the
    // section called `tinymist` — which is what reading a Lumine namespace of
    // that name used to amount to — leaves every item null.
    lumine.config.set("ide-tinymist.fontPaths", ["/fonts"]);
    lumine.config.set("ide-tinymist.formatterMode", "typstfmt");

    assert.deepEqual(adapter.getWorkspaceConfiguration("tinymist.fontPaths"), ["/fonts"]);
    assert.deepEqual(adapter.getWorkspaceConfiguration("fontPaths"), ["/fonts"]);
    assert.equal(adapter.getWorkspaceConfiguration("tinymist.formatterMode"), "typstfmt");
    assert.equal(adapter.getWorkspaceConfiguration("formatterMode"), "typstfmt");
    // The section named after the server itself carries the whole map.
    assert.deepEqual(adapter.getWorkspaceConfiguration("tinymist").fontPaths, ["/fonts"]);
    // Anything else is not ours to answer.
    assert.equal(adapter.getWorkspaceConfiguration("tinymist.tinymist"), undefined);
    assert.equal(adapter.getWorkspaceConfiguration("editor"), undefined);
  });

  it("carries the same options through the handshake and the push", () => {
    lumine.config.set("ide-tinymist.systemFonts", false);
    assert.equal(adapter.getInitializationOptions().systemFonts, false);
    assert.equal(adapter.getSettings().tinymist.systemFonts, false);
  });

  it("maps bundle export and every UFCS completion mode", () => {
    lumine.config.set("ide-tinymist.exportTarget", "bundle");
    lumine.config.set("ide-tinymist.completion.postfixUfcs", false);
    lumine.config.set("ide-tinymist.completion.postfixUfcsLeft", false);
    lumine.config.set("ide-tinymist.completion.postfixUfcsRight", false);

    const options = adapter.getWorkspaceConfiguration("tinymist");
    assert.equal(options.exportTarget, "bundle");
    assert.equal(options.completion.postfixUfcs, false);
    assert.equal(options.completion.postfixUfcsLeft, false);
    assert.equal(options.completion.postfixUfcsRight, false);
    for (const key of [
      "exportTarget",
      "completion.postfixUfcs",
      "completion.postfixUfcsLeft",
      "completion.postfixUfcsRight",
    ])
      lumine.config.unset(`ide-tinymist.${key}`);
  });

  it("uses the Typst grammar override for server-side semantic-token settings", () => {
    lumine.config.set("ide-tinymist.features.semanticTokens", false);
    lumine.config.set("ide-tinymist.features.semanticTokens", true, {
      scopeSelector: ".source.typst",
    });
    assert.equal(adapter.getWorkspaceConfiguration("tinymist").semanticTokens, "enable");
    lumine.config.unset("ide-tinymist.features.semanticTokens", {
      scopeSelector: ".source.typst",
    });
    lumine.config.unset("ide-tinymist.features.semanticTokens");
  });

  it("keeps the defaults that avoid duplicating typst-tools", () => {
    const options = adapter.getWorkspaceConfiguration("tinymist");
    // typst-tools already compiles Typst documents; both on would export twice.
    assert.equal(options.exportPdf, "never");
    assert.equal(options.formatterMode, "typstyle");
    assert.equal(options.formatterPrintWidth, 120);
    assert.equal(options.projectResolution, "singleFile");
    assert.equal(options.lint.enabled, false);
  });

  it("omits an unset path rather than sending an empty one", () => {
    const options = adapter.getWorkspaceConfiguration("tinymist");
    assert.equal(options.rootPath, undefined);
    assert.equal(options.fontPaths, undefined);
    assert.equal(options.typstExtraArgs, undefined);
    // An empty output pattern is a pattern, not an absent one, and Tinymist
    // resolves it to a relative path it then refuses.
    assert.equal(options.outputPath, undefined);
    lumine.config.set("ide-tinymist.formatterPrintWidth", 0);
    assert.equal(adapter.getWorkspaceConfiguration("tinymist").formatterPrintWidth, undefined);
  });

  it("stops the server classifying tokens when the switch is off", () => {
    // One control, not two: what the editor would discard is not computed.
    assert.equal(adapter.getWorkspaceConfiguration("tinymist").semanticTokens, "enable");
    lumine.config.set("ide-tinymist.features.semanticTokens", false);
    assert.equal(adapter.getWorkspaceConfiguration("tinymist").semanticTokens, "disable");
  });

  it("offers a switch for every capability Tinymist advertises", () => {
    // Read from the server's own capability declaration; Tinymist serves all
    // of them.
    const { configSchema } = require("../../package.json");
    assert.deepEqual(Object.keys(configSchema.features.properties), [
      "diagnostics",
      "autocomplete",
      "hover",
      "signature",
      "definition",
      "references",
      "symbols",
      "format",
      "rename",
      "codeActions",
      "inlayHints",
      "codeLens",
      "semanticTokens",
    ]);
  });
});
