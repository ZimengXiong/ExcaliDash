import React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { CreateUserForm } from "../src/pages/admin/CreateUserForm";
import { getPasswordPolicy } from "../src/utils/passwordPolicy";

const text = (node: ReactTestInstance | string): string =>
  typeof node === "string"
    ? node
    : node.children.map((child) => text(child as never)).join("");

const renderForm = (oidcEnabled = true) => {
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(
      <CreateUserForm
        oidcEnabled={oidcEnabled}
        passwordPolicy={getPasswordPolicy()}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
  });
  return renderer.root;
};

// Resolves a control the way a screen reader does: <label htmlFor> -> id.
const byLabel = (root: ReactTestInstance, label: string) => {
  const el = root
    .findAllByType("label")
    .find((candidate) => text(candidate).trim() === label);
  expect(el, `label "${label}"`).toBeDefined();
  const target = el!.props.htmlFor as string | undefined;
  expect(target, `label "${label}" has htmlFor`).toBeTruthy();
  const controls = root
    .findAll(
      (node) => typeof node.type === "string" && node.props.id === target,
    )
    .filter((node) =>
      ["input", "button", "select"].includes(node.type as string),
    );
  expect(controls, `control for "${label}"`).toHaveLength(1);
  return controls[0];
};

describe("CreateUserForm labels", () => {
  it.each([
    ["Email", "input"],
    ["Name", "input"],
    ["Username (optional)", "input"],
    ["Temporary Password", "input"],
    ["Account Type", "button"],
    ["Password Reset", "button"],
    ["Account Status", "button"],
  ])("associates the %s label with its control", (label, tag) => {
    expect(byLabel(renderForm(), label).type).toBe(tag);
  });

  it("keeps the current value in a toggle button's accessible name", () => {
    const root = renderForm();
    const status = byLabel(root, "Account Status");
    const names = (status.props["aria-labelledby"] as string).split(" ");
    const resolved = names.map((id) =>
      text(root.findAll((node) => node.props.id === id)[0]!),
    );
    expect(resolved.join(" ").trim()).toBe("Account Status Active");
  });

  it("gives every control a unique id", () => {
    const root = renderForm();
    const ids = root
      .findAll((node) => typeof node.type === "string" && !!node.props.id)
      .map((node) => node.props.id as string);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
