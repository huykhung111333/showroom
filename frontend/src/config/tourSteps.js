export const FALLBACK_TOUR_STEPS = [
  {
    id: "overview",
    hotspotId: "overview",
    title: "Product Overview",
    description: "A complete view of the product and its main silhouette.",
    cameraPosition: [0, 1.55, 3],
    target: [0, 1.2, 0],
    duration: 1.2,
  },
  {
    id: "material",
    hotspotId: "finish",
    title: "Material Detail",
    description: "A closer look at the product finish and surface treatment.",
    cameraPosition: [-1.5, 1.35, 2],
    target: [-0.35, 1.1, 0],
    duration: 1.2,
  },
  {
    id: "design",
    hotspotId: "detail",
    title: "Design Detail",
    description: "Explore the form and smaller design details from the side.",
    cameraPosition: [1.5, 1.4, 2],
    target: [0.35, 1.1, 0],
    duration: 1.2,
  },
];
