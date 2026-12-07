import { describe, expect, it } from "vitest";
import { barcodeFromFileName, planBulkPhotos, type BulkProduct } from "./productPhotos";

describe("barcodeFromFileName", () => {
  it("toma el código de barras del nombre del archivo", () => {
    expect(barcodeFromFileName("7791293043937.png")).toBe("7791293043937");
    expect(barcodeFromFileName("7791293043937.JPG")).toBe("7791293043937");
    expect(barcodeFromFileName("C:\\fotos\\0077900001.webp")).toBe("0077900001");
  });
  it("tolera la copia numerada que agrega el sistema operativo", () => {
    expect(barcodeFromFileName("7791293043937 (1).jpeg")).toBe("7791293043937");
  });
  it("rechaza nombres que no son códigos o archivos que no son fotos", () => {
    expect(barcodeFromFileName("rexona.png")).toBeNull();
    expect(barcodeFromFileName("7791293043937.gif")).toBeNull();
    expect(barcodeFromFileName("12345.png")).toBeNull();
  });
});

describe("planBulkPhotos", () => {
  const products: BulkProduct[] = [
    { id: "a", name: "Rexona", manufacturer_barcode: "7791293043937", photo_path: null },
    { id: "b", name: "Tofu", manufacturer_barcode: "7790000000007", photo_path: "b/1.webp" },
    { id: "c", name: "Granel", manufacturer_barcode: null, photo_path: null }
  ];
  it("asigna cada foto al producto con ese código y separa lo que no se puede subir", () => {
    const files = ["7791293043937.png", "7790000000007.jpg", "7790000000007 (1).jpg", "1111111111111.png", "foto.png"].map((name) => ({ name }));
    const plan = planBulkPhotos(files, products);
    expect(plan.matched.map((m) => [m.file.name, m.product.id, m.replaces])).toEqual([
      ["7791293043937.png", "a", false],
      ["7790000000007.jpg", "b", true]
    ]);
    expect(plan.repeated.map((r) => r.file.name)).toEqual(["7790000000007 (1).jpg"]);
    expect(plan.unknown.map((u) => u.barcode)).toEqual(["1111111111111"]);
    expect(plan.invalid.map((f) => f.name)).toEqual(["foto.png"]);
  });
});
