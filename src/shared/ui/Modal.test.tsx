// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Modal } from "./Modal";
import { TextField } from "./TextField";

// Como el navegador: showModal() abre el diálogo y lleva el foco a lo primero enfocable (la cruz).
const original = HTMLDialogElement.prototype.showModal;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
    this.querySelector<HTMLElement>("button, input")?.focus();
  };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  HTMLDialogElement.prototype.showModal = original;
});

function render(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
}

describe("Modal", () => {
  it("al abrir deja el foco en el campo con autoFocus, no en la cruz de cerrar", () => {
    render(
      <Modal open title="Peso de Lenteja" onClose={() => undefined}>
        <TextField label="Peso leído en la balanza" autoFocus defaultValue="" />
      </Modal>
    );
    expect(document.activeElement).toBe(document.querySelector("input"));
  });

  it("sin campo con autoFocus, el foco queda donde lo pone el navegador", () => {
    render(
      <Modal open title="¿Anular la venta?" onClose={() => undefined}>
        <TextField label="Motivo" defaultValue="" />
      </Modal>
    );
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Cerrar");
  });
});
