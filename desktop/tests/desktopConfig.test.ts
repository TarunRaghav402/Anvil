import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";

test("electron-builder.yml and desktop assets are properly configured", () => {
  const rootDir = path.resolve(__dirname, "../..");
  const builderYmlPath = path.join(rootDir, "electron-builder.yml");

  assert.ok(fs.existsSync(builderYmlPath), "electron-builder.yml must exist at root");

  const ymlContent = fs.readFileSync(builderYmlPath, "utf-8");

  // App ID and Product
  assert.match(ymlContent, /appId:\s*com\.anvil\.ide/);
  assert.match(ymlContent, /productName:\s*Anvil/);

  // GitHub Releases publish config
  assert.match(ymlContent, /provider:\s*github/);
  assert.match(ymlContent, /owner:\s*TarunRaghav402/);
  assert.match(ymlContent, /repo:\s*Anvil/);

  // macOS config
  assert.match(ymlContent, /target:\s*dmg/);
  assert.match(ymlContent, /arm64/);
  assert.match(ymlContent, /hardenedRuntime:\s*true/);
  assert.match(ymlContent, /entitlements:\s*desktop\/entitlements\.mac\.plist/);

  // Windows config
  assert.match(ymlContent, /target:\s*nsis/);
  assert.match(ymlContent, /shortcutName:\s*Anvil/);

  // Linux config
  assert.match(ymlContent, /target:\s*AppImage/);
  assert.match(ymlContent, /target:\s*deb/);

  // Assets
  const assetsDir = path.join(rootDir, "desktop", "assets");
  assert.ok(fs.existsSync(path.join(assetsDir, "icon.png")), "icon.png must exist");
  assert.ok(fs.existsSync(path.join(assetsDir, "icon.icns")), "icon.icns must exist");
  assert.ok(fs.existsSync(path.join(assetsDir, "icon.ico")), "icon.ico must exist");
  assert.ok(fs.existsSync(path.join(assetsDir, "icon.svg")), "icon.svg must exist");

  // Entitlements
  const entitlements = path.join(rootDir, "desktop", "entitlements.mac.plist");
  assert.ok(fs.existsSync(entitlements), "entitlements.mac.plist must exist");
});

test("desktop/package.json contains required scripts and entrypoint", () => {
  const desktopPkgPath = path.resolve(__dirname, "../package.json");
  const raw = fs.readFileSync(desktopPkgPath, "utf-8");
  const pkg = JSON.parse(raw);

  assert.equal(pkg.name, "anvil-desktop");
  assert.equal(pkg.main, "dist/main/main.js");
  assert.ok(pkg.scripts.build, "build script must exist");
  assert.ok(pkg.scripts.dist, "dist script must exist");
  assert.ok(pkg.scripts.test, "test script must exist");
  assert.ok(pkg.dependencies["electron-updater"], "electron-updater dependency must exist");
});
