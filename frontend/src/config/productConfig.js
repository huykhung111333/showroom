export const FALLBACK_PRODUCT_CONFIG = {
  id: "main-product",
  name: "Main Product",
  modelPath: "/models/product.glb",
  defaultColorId: "default",
  defaultMaterialId: "default",
  colors: [
    {
      id: "default",
      name: "Default",
      color: "#ffffff",
      preserveOriginal: true,
    },
    {
      id: "black",
      name: "Black",
      color: "#111111",
    },
    {
      id: "rose",
      name: "Rose",
      color: "#d9a3a8",
    },
  ],
  materials: [
    {
      id: "default",
      name: "Default",
      roughness: 0.5,
      metalness: 0,
      preserveOriginal: true,
    },
    {
      id: "matte",
      name: "Matte",
      roughness: 0.9,
      metalness: 0,
    },
    {
      id: "polished",
      name: "Polished",
      roughness: 0.2,
      metalness: 0.15,
    },
    {
      id: "metal",
      name: "Metal",
      roughness: 0.3,
      metalness: 0.85,
    },
  ],
};
