# Asset Optimization Checklist

## GLB and glTF

- Keep each GLB below 10 MB when possible.
- Remove unused meshes, materials, animations, cameras, and lights before export.
- Reduce polygon count for details that are not visible at the intended camera distance.
- Prefer a small number of reusable materials and textures.
- Test the optimized asset in the showroom before replacing the source file.

## Textures

- Prefer 1K or 2K textures for web delivery.
- Avoid 4K textures unless close-up inspection clearly requires them.
- Remove unused texture channels and alpha data.
- Use compressed texture formats when the target browser and delivery pipeline support them.

## HDR Environments

- Keep HDR environment files below 2 MB when possible.
- Use the lowest resolution that still produces acceptable reflections and lighting.
- Avoid shipping multiple large HDR files unless users actively switch environments.

## glTF Transform CLI

glTF Transform is suitable for inspecting and optimizing GLB and glTF assets.

Install the CLI:

```bash
npm install --global @gltf-transform/cli
```

Inspect an asset:

```bash
gltf-transform inspect input.glb
```

Optimize an asset:

```bash
gltf-transform optimize input.glb output.glb
```

Always compare the optimized model against the original for material appearance,
animation behavior, scale, and mesh quality before publishing it.
