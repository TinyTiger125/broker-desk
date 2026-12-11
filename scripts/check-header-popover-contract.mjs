import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const component = read("src/components/header-popover.tsx");
const navigation = read("src/components/app-nav.tsx");
const styles = read("src/app/globals.css");
const failures = [];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

expect(component.includes('"use client"'), "Header popover behavior must be isolated in a client component.");
expect(component.includes('import { Button, Popover } from "antd"'), "Header popover must use the canonical Ant trigger and popover components.");
expect(component.includes('<Popover') && component.includes('trigger={["hover","click"]'), "Header popover must retain hover and click entry points.");
expect(component.includes("open={open}") && component.includes("onOpenChange={setOpen}"), "Header popover open state must remain controlled.");
expect(component.includes("<Button ref={ref}") && component.includes("aria-expanded={open}"), "Header popover trigger must expose a focusable expanded state.");
expect(component.includes('aria-haspopup="dialog"'), "Header popover trigger must identify its dialog-like popup.");
expect(/e\.key\s*===\s*"Escape"/.test(component) && component.includes("setOpen(false)"), "Escape must close the menu.");
expect(component.includes("ref.current?.focus()"), "Escape close must return focus to the trigger.");
expect(component.includes('content={<div className="bd-settings-content"'), "Header popover content must retain the bounded settings surface.");
expect((navigation.match(/<HeaderPopover/g) ?? []).length === 2, "Mobile and desktop must each expose one merged account/workspace menu.");
expect((navigation.match(/menuCopy\.accountWorkspace/g) ?? []).length >= 4, "The merged account/workspace menu must be named consistently across both responsive branches.");
expect(!navigation.includes('app-header-menu-panel right-0 mt-2'), "Header panels must not retain the old pointer gap utility.");
expect(styles.includes(".app-header-menu-panel") && styles.includes("margin-top: 0.25rem"), "Header panel spacing must remain within the shared hover grace area.");

if (failures.length > 0) {
  console.error("Header popover contract failed:\n" + failures.map((failure) => `- ${failure}`).join("\n"));
  process.exit(1);
}

console.log("Header popover contract passed.");
