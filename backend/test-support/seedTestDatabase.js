import prisma from "../src/lib/prisma.js";
import { validateAsset } from "../src/lib/assetService.js";

const productId = "chair";

const hotspots = [
  {
    id: "overview",
    title: "Product Overview",
    description: "Main product viewing point with the best showroom angle.",
    markerPosition: [0, 1.35, 0.45],
    cameraPosition: [0, 1.55, 2.8],
    target: [0, 1.35, 0.45],
  },
  {
    id: "finish",
    title: "Material Finish",
    description: "Premium surface treatment designed for close-up inspection.",
    markerPosition: [-0.55, 1.05, 0.25],
    cameraPosition: [-1.8, 1.35, 2],
    target: [-0.55, 1.05, 0.25],
  },
  {
    id: "detail",
    title: "Design Detail",
    description: "Key exterior detail that highlights the product form.",
    markerPosition: [0.55, 1.1, 0.2],
    cameraPosition: [1.8, 1.4, 2],
    target: [0.55, 1.1, 0.2],
  },
];

const tourSteps = [
  {
    id: "overview",
    order: 0,
    hotspotId: "overview",
    title: "Product Overview",
    description: "A complete view of the product and its main silhouette.",
    cameraPosition: [0, 1.55, 3],
    target: [0, 1.2, 0],
    duration: 1.2,
  },
  {
    id: "material",
    order: 1,
    hotspotId: "finish",
    title: "Material Detail",
    description: "A closer look at the product finish and surface treatment.",
    cameraPosition: [-1.5, 1.35, 2],
    target: [-0.35, 1.1, 0],
    duration: 1.2,
  },
  {
    id: "design",
    order: 2,
    hotspotId: "detail",
    title: "Design Detail",
    description: "Explore the form and smaller design details from the side.",
    cameraPosition: [1.5, 1.4, 2],
    target: [0.35, 1.1, 0],
    duration: 1.2,
  },
];

const colors = [
  { id: "default", label: "Default", value: "#ffffff", preserveOriginal: true },
  { id: "black", label: "Black", value: "#111111" },
  { id: "rose", label: "Rose", value: "#d9a3a8" },
];

const materials = [
  {
    id: "default",
    label: "Default",
    roughness: 0.5,
    metalness: 0,
    preserveOriginal: true,
  },
  { id: "matte", label: "Matte", roughness: 0.9, metalness: 0 },
  { id: "polished", label: "Polished", roughness: 0.2, metalness: 0.15 },
  { id: "metal", label: "Metal", roughness: 0.3, metalness: 0.85 },
];

const tableConfig = {
  product: {
    id: "table",
    name: "Display Table",
    description: "Second product for multi-product showroom testing",
    modelUrl: "models/table.glb",
    defaultColorId: "table-natural",
    defaultMaterialId: "table-oak",
  },
  hotspots: [
    {
      id: "table-overview",
      title: "Table Overview",
      description: "Full view of the display table.",
      markerPosition: [0, 0.8, 0.35],
      cameraPosition: [0, 1.4, 3],
      target: [0, 0.75, 0],
    },
    {
      id: "table-edge",
      title: "Table Edge",
      description: "Close-up view of the table edge detail.",
      markerPosition: [0.7, 0.75, 0.25],
      cameraPosition: [2, 1.2, 2],
      target: [0.7, 0.75, 0.25],
    },
  ],
  tourSteps: [
    {
      id: "table-tour-overview",
      order: 0,
      hotspotId: "table-overview",
      title: "Table Overview",
      description: "Explore the full table silhouette.",
      cameraPosition: [0, 1.4, 3],
      target: [0, 0.75, 0],
      duration: 1.2,
    },
    {
      id: "table-tour-edge",
      order: 1,
      hotspotId: "table-edge",
      title: "Edge Detail",
      description: "Inspect the edge construction.",
      cameraPosition: [2, 1.2, 2],
      target: [0.7, 0.75, 0.25],
      duration: 1.2,
    },
  ],
  colors: [
    { id: "table-natural", label: "Natural", value: "#b8875b" },
    { id: "table-walnut", label: "Walnut", value: "#5c3825" },
  ],
  materials: [
    {
      id: "table-oak",
      label: "Oak",
      roughness: 0.72,
      metalness: 0,
    },
    {
      id: "table-gloss",
      label: "Gloss",
      roughness: 0.25,
      metalness: 0.05,
    },
  ],
};

async function seed() {
  await prisma.$transaction(async (tx) => {
    const chairModelAsset = await tx.asset.upsert({
      where: { key: "models/product.glb" },
      update: { kind: "MODEL" },
      create: { key: "models/product.glb", kind: "MODEL" },
    });
    await tx.product.upsert({
      where: { id: productId },
      update: {
        name: "Modern Chair",
        description: "Demo showroom product",
        modelUrl: "models/product.glb",
        modelAssetId: chairModelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        defaultColorId: "default",
        defaultMaterialId: "default",
      },
      create: {
        id: productId,
        name: "Modern Chair",
        description: "Demo showroom product",
        modelUrl: "models/product.glb",
        modelAssetId: chairModelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        defaultColorId: "default",
        defaultMaterialId: "default",
      },
    });

    await tx.tourStep.deleteMany({ where: { productId } });
    await tx.hotspot.deleteMany({ where: { productId } });
    await tx.productColor.deleteMany({ where: { productId } });
    await tx.productMaterial.deleteMany({ where: { productId } });

    await tx.hotspot.createMany({
      data: hotspots.map((hotspot) => ({ ...hotspot, productId })),
    });
    await tx.tourStep.createMany({
      data: tourSteps.map((step) => ({ ...step, productId })),
    });
    await tx.productColor.createMany({
      data: colors.map((color) => ({ ...color, productId })),
    });
    await tx.productMaterial.createMany({
      data: materials.map((material) => ({ ...material, productId })),
    });

    const tableProductId = tableConfig.product.id;
    const tableModelAsset = await tx.asset.upsert({
      where: { key: tableConfig.product.modelUrl },
      update: { kind: "MODEL" },
      create: { key: tableConfig.product.modelUrl, kind: "MODEL" },
    });

    await tx.product.upsert({
      where: { id: tableProductId },
      update: {
        ...tableConfig.product,
        modelAssetId: tableModelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
      create: {
        ...tableConfig.product,
        modelAssetId: tableModelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await tx.tourStep.deleteMany({ where: { productId: tableProductId } });
    await tx.hotspot.deleteMany({ where: { productId: tableProductId } });
    await tx.productColor.deleteMany({ where: { productId: tableProductId } });
    await tx.productMaterial.deleteMany({
      where: { productId: tableProductId },
    });
    await tx.hotspot.createMany({
      data: tableConfig.hotspots.map((hotspot) => ({
        ...hotspot,
        productId: tableProductId,
      })),
    });
    await tx.tourStep.createMany({
      data: tableConfig.tourSteps.map((step) => ({
        ...step,
        productId: tableProductId,
      })),
    });
    await tx.productColor.createMany({
      data: tableConfig.colors.map((color) => ({
        ...color,
        productId: tableProductId,
      })),
    });
    await tx.productMaterial.createMany({
      data: tableConfig.materials.map((material) => ({
        ...material,
        productId: tableProductId,
      })),
    });

    // Demo environments are only seeded for local development.
    // In production (STORAGE_PROVIDER=r2) environments are managed via hdr-sync.
    if (process.env.STORAGE_PROVIDER !== "r2") {
      const environments = [
        {
          id: "studio",
          name: "Studio",
          hdrUrl: "hdr/studio.hdr",
          ambientIntensity: 0.8,
          directionalIntensity: 1.4,
          directionalPosition: [4, 6, 4],
          environmentIntensity: 1,
          backgroundMode: "color",
          backgroundColor: "#f2f0eb",
          backgroundBlurriness: 0.35,
          isDefault: true,
        },
        {
          id: "garden",
          name: "Garden",
          hdrUrl: "hdr/garden.hdr",
          ambientIntensity: 0.45,
          directionalIntensity: 0.9,
          directionalPosition: [-4, 4, 3],
          environmentIntensity: 1.35,
          backgroundMode: "blurred-hdr",
          backgroundColor: "#f2f0eb",
          backgroundBlurriness: 0.45,
          isDefault: false,
        },
      ];

      for (const environment of environments) {
        const hdrAsset = await tx.asset.upsert({
          where: { key: environment.hdrUrl },
          update: { kind: "HDR" },
          create: { key: environment.hdrUrl, kind: "HDR" },
        });
        await tx.environment.upsert({
          where: { id: environment.id },
          update: { ...environment, hdrAssetId: hdrAsset.id },
          create: { ...environment, hdrAssetId: hdrAsset.id },
        });
      }
    }
  });

  const assets = await prisma.asset.findMany({ select: { id: true } });
  for (const asset of assets) {
    await validateAsset(asset.id);
  }

  await seedBuiltInPresets();
}

async function seedBuiltInPresets() {
  const presets = [
    // Lighting presets
    { name: "Studio Light", category: "lighting", config: { ambientIntensity: 0.8, directionalIntensity: 1.4, preset: "studio" } },
    { name: "Outdoor Soft", category: "lighting", config: { ambientIntensity: 0.6, directionalIntensity: 0.9, preset: "outdoor" } },
    { name: "Sunset Warm", category: "lighting", config: { ambientIntensity: 0.4, directionalIntensity: 1.1, preset: "sunset" } },
    // Floor presets
    { name: "Studio White", category: "floor", config: { color: "#f2f0eb", roughness: 0.8, metalness: 0 } },
    { name: "Marble", category: "floor", config: { color: "#e8e4df", roughness: 0.2, metalness: 0.05 } },
    { name: "Concrete", category: "floor", config: { color: "#9e9e9e", roughness: 0.9, metalness: 0 } },
    { name: "Dark Wood", category: "floor", config: { color: "#5c3825", roughness: 0.7, metalness: 0 } },
    // Camera animation presets
    { name: "Smooth Orbit", category: "camera_animation", config: { preset: "smooth_orbit", speedMultiplier: 1 } },
    { name: "Zoom In", category: "camera_animation", config: { preset: "zoom_in", speedMultiplier: 1.5 } },
    { name: "Pan Left", category: "camera_animation", config: { preset: "pan_left", speedMultiplier: 1 } },
    { name: "Pan Right", category: "camera_animation", config: { preset: "pan_right", speedMultiplier: 1 } },
    { name: "Overview to Detail", category: "camera_animation", config: { preset: "overview_to_detail", speedMultiplier: 1 } },
  ];

  for (const preset of presets) {
    await prisma.productPreset.upsert({
      where: { name: preset.name },
      update: { config: preset.config },
      create: { name: preset.name, category: preset.category, isBuiltIn: true, config: preset.config },
    });
  }
}

seed()
  .then(() => {
    console.log("Database seeded");
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
