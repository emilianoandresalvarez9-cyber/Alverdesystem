import { useState } from "react";
import { ProductArt } from "./ProductArt";
import { FEATURED_PRODUCTS, featuredPhotoSrc, type FeaturedProduct } from "./shopInfo";

/** Algunos de los productos del local. Muestra la foto si está cargada; si no, una ilustración. */
export function FeaturedProducts() {
  return (
    <ul className="destacados">
      {FEATURED_PRODUCTS.map((product, index) => <FeaturedCard key={product.slug} product={product} order={index} />)}
    </ul>
  );
}

function FeaturedCard({ product, order }: { product: FeaturedProduct; order: number }) {
  // La foto es opcional (public/productos/LEEME.txt): hasta saber que cargó se ve la ilustración.
  const [photo, setPhoto] = useState<"pendiente" | "cargada" | "sin-foto">("pendiente");
  return (
    <li className="destacado" style={{ animationDelay: `${order * 90}ms` }}>
      <div className="destacado__imagen">
        {photo !== "cargada" && <ProductArt kind={product.art} />}
        {photo !== "sin-foto" && (
          <img
            className={photo === "cargada" ? "destacado__foto" : "destacado__foto destacado__foto--espera"}
            src={featuredPhotoSrc(product)}
            alt={`${product.name} ${product.brand}`}
            loading="lazy"
            onLoad={() => setPhoto("cargada")}
            onError={() => setPhoto("sin-foto")}
          />
        )}
      </div>
      <div className="destacado__texto">
        <h3 className="destacado__nombre">{product.name}</h3>
        <p className="destacado__marca">{product.brand}</p>
        <p className="destacado__detalle">{product.description}</p>
      </div>
    </li>
  );
}
